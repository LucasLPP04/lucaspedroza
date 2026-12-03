// Guarda os pedidos no banco (Cloudflare D1) e entrega os ingressos quando o pagamento é aprovado.
import { buscaPagamento, pagamentosDoPedido, nomeContaAtual } from "./mercadopago.js";
import { pdfIngressos } from "./ingresso-pdf.js";
import { emailsDoPedido, avisaVenda } from "./email.js";
import { conteudoQR, agoraISO } from "./util.js";
import { atualizaPlanilha } from "./planilha.js";
import { aplicaPatrocinio } from "../patrocinio.js";

// Guarda os erros para a organização (e eu) conseguirmos ver o que aconteceu.
export async function registraFalha(env, onde, e) {
  try { await env.DB.prepare("INSERT INTO falhas (quando, onde, msg) VALUES (?, ?, ?)").bind(agoraISO(), String(onde).slice(0, 80), String((e && (e.stack || e.message)) || e).slice(0, 800)).run(); } catch { /* nunca atrapalha */ }
}

export async function salvaPedido(env, pedido) {
  const stmts = [
    env.DB.prepare(`INSERT INTO pedidos (id, criado_em, status, total, n_ingressos, camisas, entrega, comprador, novidades, origem, conta) VALUES (?, ?, 'pendente', ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(pedido.id, agoraISO(), pedido.total, pedido.ingressos.length, JSON.stringify(pedido.camisas), pedido.entrega, JSON.stringify(pedido.comprador), pedido.novidades ? 1 : 0, pedido.origem || null, nomeContaAtual(env)),
  ];
  if (pedido.cupom) stmts.push(env.DB.prepare("UPDATE pedidos SET cupom = ?, desconto = ? WHERE id = ?").bind(pedido.cupom, pedido.desconto, pedido.id));
  for (const i of pedido.ingressos)
    stmts.push(env.DB.prepare(`INSERT INTO ingressos (codigo, pedido_id, nome, cpf, nasc, tel, email) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(i.codigo, pedido.id, i.nome, i.cpf, i.nasc, i.tel, i.email));
  await env.DB.batch(stmts);
}

export async function lePedido(env, id) {
  const p = await env.DB.prepare("SELECT * FROM pedidos WHERE id = ?").bind(id).first();
  if (!p) return null;
  p.comprador = JSON.parse(p.comprador);
  p.camisas = JSON.parse(p.camisas);
  return p;
}

const SITUACAO = { approved: "pago", authorized: "pendente", pending: "pendente", in_process: "pendente", in_mediation: "pago", rejected: "recusado", cancelled: "cancelado", refunded: "reembolsado", charged_back: "reembolsado" };

export async function logoClaro(env, base) {
  try {
    const r = await env.ASSETS.fetch(new URL("/img/logo-ticket.jpg", base));
    if (r.ok) return new Uint8Array(await r.arrayBuffer());
  } catch { /* sem logo, o PDF usa texto */ }
  return null;
}

// Quanto o Mercado Pago cobrou de taxa e quanto fica para a organização.
export function valores(pg) {
  const bruto = Number(pg.transaction_amount) || 0;
  const det = pg.transaction_details || {};
  if (det.net_received_amount != null) {
    const liquido = Number(det.net_received_amount);
    return { taxa: Math.round((bruto - liquido) * 100) / 100, liquido };
  }
  const taxa = (pg.fee_details || []).filter((f) => !f.fee_payer || f.fee_payer === "collector").reduce((s, f) => s + (Number(f.amount) || 0), 0);
  return { taxa: Math.round(taxa * 100) / 100, liquido: Math.round((bruto - taxa) * 100) / 100 };
}

// Aplica o que o Mercado Pago diz de um pagamento ao pedido. Entrega os ingressos uma única vez.
export async function aplicaPagamento(env, pagamento, base) {
  const id = pagamento.external_reference;
  if (!id) return null;
  const pedido = await lePedido(env, id);
  if (!pedido) return null;
  let nova = SITUACAO[pagamento.status] || "pendente";
  // devolução que cobre o que a organização recebeu (valor líquido, sem a taxa) conta como devolução total
  const devolvido = Number(pagamento.transaction_amount_refunded || 0);
  const det = pagamento.transaction_details || {};
  const recebido = Math.min(Number(pagamento.transaction_amount || 0), pedido.valor_liquido != null ? Number(pedido.valor_liquido) : Infinity, det.net_received_amount != null ? Number(det.net_received_amount) : Infinity);
  if (nova === "pago" && devolvido > 0 && devolvido + 0.01 >= recebido) nova = "reembolsado";

  if (nova === "pago") {
    if (Number(pagamento.transaction_amount) + 0.001 < Number(pedido.total)) {
      await env.DB.prepare("UPDATE pedidos SET mp_pagamento = ?, mp_status = ?, erro_email = ? WHERE id = ?")
        .bind(String(pagamento.id), pagamento.status, "valor pago menor que o total", id).run();
      return "pendente";
    }
    // só um aviso consegue passar o pedido para "pago": os outros param aqui
    const v = valores(pagamento);
    const r = await env.DB.prepare("UPDATE pedidos SET status = 'pago', mp_pagamento = ?, mp_status = ?, forma_pagamento = ?, pago_em = ?, valor_taxa = ?, valor_liquido = ?, conta = ? WHERE id = ? AND status != 'pago'")
      .bind(String(pagamento.id), pagamento.status, pagamento.payment_type_id || null, agoraISO(), v.taxa, v.liquido, pagamento._conta || pedido.conta || nomeContaAtual(env), id).run();
    // quando o dinheiro fica disponível para retirar no Mercado Pago (cartão demora mais que Pix)
    if (pagamento.money_release_date) {
      try { await env.DB.prepare("UPDATE pedidos SET libera_em = ? WHERE id = ?").bind(new Date(pagamento.money_release_date).toISOString(), id).run(); } catch { /* coluna nova: nunca atrapalha */ }
    }
    if (r.meta && r.meta.changes === 1) {
      await entrega(env, { ...pedido, status: "pago" }, base);
      // aviso para a organização (nunca atrapalha a entrega do ingresso)
      try {
        const { results } = await env.DB.prepare("SELECT nome FROM ingressos WHERE pedido_id = ? ORDER BY rowid").bind(pedido.id).all();
        await avisaVenda(env, { ...pedido, status: "pago" }, results);
      } catch (e) { await registraFalha(env, "aviso de venda " + pedido.id, e); }
      await atualizaPlanilha(env, ["V-" + pedido.id]); // planilha do Google (nunca atrapalha)
    }
    return "pago";
  }

  // pago e depois estornado: o ingresso deixa de valer
  if (pedido.status === "pago" && (nova === "reembolsado" || nova === "cancelado")) {
    await env.DB.prepare("UPDATE pedidos SET status = ?, mp_status = ? WHERE id = ?").bind(nova, pagamento.status, id).run();
    try { await env.DB.prepare("UPDATE pedidos SET devolvido_em = ? WHERE id = ?").bind(agoraISO(), id).run(); } catch { /* coluna nova */ }
    await atualizaPlanilha(env, ["D-" + id]);
    return nova;
  }
  if (pedido.status !== "pago") {
    await env.DB.prepare("UPDATE pedidos SET status = ?, mp_pagamento = ?, mp_status = ? WHERE id = ?").bind(nova, String(pagamento.id), pagamento.status, id).run();
  }
  return pedido.status === "pago" ? "pago" : nova;
}

// Gera os PDFs e manda os e-mails. Pode ser chamada de novo pelo relatório para reenviar.
export async function entrega(env, pedido, base) {
  const { results } = await env.DB.prepare("SELECT * FROM ingressos WHERE pedido_id = ? ORDER BY rowid").bind(pedido.id).all();
  try {
    const logo = await logoClaro(env, base);
    const lista = [];
    for (const i of results) lista.push({ ...i, qr: await conteudoQR(env, i.codigo) });
    const pdfs = new Map();
    for (const i of lista) pdfs.set(i.codigo, await pdfIngressos([i], logo));
    await emailsDoPedido(env, pedido, lista, pdfs);
    await env.DB.prepare("UPDATE pedidos SET emails_em = ?, erro_email = NULL WHERE id = ?").bind(agoraISO(), pedido.id).run();
    return true;
  } catch (e) {
    await registraFalha(env, "e-mail " + pedido.id, e);
    await env.DB.prepare("UPDATE pedidos SET erro_email = ? WHERE id = ?").bind(String(e.message || e).slice(0, 500), pedido.id).run();
    return false;
  }
}

export async function processaAviso(env, pagamentoId, base) {
  const pg = await buscaPagamento(env, pagamentoId);
  if (String(pg.external_reference || "").startsWith("PAT-")) return aplicaPatrocinio(env, pg); // pagamento de cota de patrocínio
  return aplicaPagamento(env, pg, base);
}

// Confere todos os pedidos pagos direto no Mercado Pago (pega devoluções e estornos que não foram avisados).
export async function confereDevolucoes(env, base) {
  const { results } = await env.DB.prepare("SELECT id FROM pedidos WHERE status = 'pago' AND mp_pagamento IS NOT NULL").all();
  let devolvidos = 0;
  for (const r of results) {
    try { const st = await sincroniza(env, r.id, base); if (st && st !== "pago") devolvidos++; } catch { /* segue para o próximo */ }
  }
  // patrocínios pagos também
  try {
    const { results: pats } = await env.DB.prepare("SELECT id, mp_pagamento, conta FROM patrocinios WHERE situacao = 'pago' AND mp_pagamento IS NOT NULL").all();
    for (const r of pats) {
      try { const st = await aplicaPatrocinio(env, await buscaPagamento(env, r.mp_pagamento, r.conta)); if (st && st !== "pago") devolvidos++; } catch { /* segue */ }
    }
    return { conferidos: results.length + pats.length, devolvidos };
  } catch { /* colunas novas ainda não criadas */ }
  return { conferidos: results.length, devolvidos };
}

// Quando a pessoa volta do Mercado Pago, confere o pedido direto na fonte (caso o aviso atrase).
export async function sincroniza(env, id, base) {
  const pedido = await lePedido(env, id);
  if (!pedido) return null;
  if (pedido.status === "pago" && pedido.mp_pagamento) {
    const pg = await buscaPagamento(env, pedido.mp_pagamento, pedido.conta);
    const st = (await aplicaPagamento(env, pg, base)) || "pago";
    if (st === "pago" && !pedido.emails_em) await entrega(env, pedido, base); // o e-mail falhou antes: tenta de novo
    return st;
  }
  const lista = await pagamentosDoPedido(env, id, pedido.conta);
  let st = pedido.status;
  const aprovado = lista.find((x) => x.status === "approved");
  if (aprovado) return aplicaPagamento(env, aprovado, base);
  if (lista[0]) st = await aplicaPagamento(env, lista[0], base);
  return st;
}
