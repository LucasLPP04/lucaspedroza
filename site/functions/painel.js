// /painel: área da organização, com senha (ADMIN_KEY).
//   GET  /painel                  resumo das vendas e lista de ingressos com nomes
//   GET  /painel?tipo=pedidos     planilha: um pedido por linha, com taxa e valor líquido
//   GET  /painel?tipo=ingressos   planilha: uma pessoa por linha
//   GET  /painel?tipo=camisas     planilha: uma camisa por linha
//   GET  /painel?tipo=dinheiro    planilha: gastos, retiradas e entradas, com o resumo
//   GET  /painel?nota=ID          a nota fiscal de um gasto
//   POST /painel  acao=entrar | sair | teste (envia um ingresso de teste) | reenviar (id do pedido)
//                 mov (registra gasto, retirada ou entrada) | apagar-mov (id)
import { lePedido, entrega, logoClaro, confereDevolucoes } from "./api/_lib/pedidos.js";
import { faixa } from "./api/_lib/regras.js";
import { brl, novoId, conteudoQR } from "./api/_lib/util.js";
import { pdfIngressos } from "./api/_lib/ingresso-pdf.js";
import { emailsDoPedido, envia, moldura, organizacao } from "./api/_lib/email.js";
import { LEMBRETES, dispara, quantos } from "./api/lembretes.js";
import { COTAS } from "./api/patrocinio.js";
import { planilhaCompleta } from "./api/_lib/planilha.js";
import { patrociniosPagos, movimentos, secaoHtml, registra, apaga, nota, planilha, ESTILO_DINHEIRO, SCRIPT_DINHEIRO } from "./api/_lib/dinheiro.js";
import { logado, senhaCerta, entra, sai, telaSenha, lerFormulario, esc, ESTILO } from "./api/_lib/sessao.js";

const cel = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
const csv = (linhas) => "﻿" + linhas.map((l) => l.map(cel).join(";")).join("\r\n");
const FORMA = { bank_transfer: "Pix", credit_card: "Cartão de crédito", debit_card: "Cartão de débito", ticket: "Boleto", account_money: "Saldo Mercado Pago", prepaid_card: "Cartão pré-pago" };
const SIT_PAT = { pago: "Pago", aguardando: "Aguardando pagamento", recusado: "Pagamento recusado", cancelado: "Pagamento cancelado", devolvido: "Devolvido" };
const forma = (f) => FORMA[f] || f || "";
const num = (v) => (v == null || v === "" ? "" : Number(v).toFixed(2).replace(".", ","));
// data e hora no horário da Bahia
const quando = (iso) => { if (!iso) return ""; const d = new Date(new Date(iso).getTime() - 3 * 3600000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`; };
const nascBR = (s) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s || "");

function baixa(nome, linhas) {
  return new Response(csv(linhas), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nome}"`, "Cache-Control": "no-store" } });
}

export async function onRequestGet({ request, env }) {
  if (!(await logado(request, env, "adm"))) return telaSenha({ titulo: "Painel de vendas", acao: "/painel" });
  const url = new URL(request.url);
  if (url.searchParams.get("nota")) return nota(env, url.searchParams.get("nota"));
  if (url.searchParams.get("logo")) {
    const r = await env.DB.prepare("SELECT logo, logo_tipo FROM patrocinios WHERE id = ? AND logo IS NOT NULL").bind(url.searchParams.get("logo")).first();
    if (!r) return new Response("Logo não encontrada.", { status: 404 });
    return new Response(new Uint8Array(r.logo), { headers: { "Content-Type": r.logo_tipo || "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:" } });
  }
  return painel(env, url.searchParams.get("tipo"), url.searchParams.get("msg"));
}

export async function onRequestPost({ request, env }) {
  const f = await lerFormulario(request);
  const acao = f.get("acao");
  if (acao === "entrar") {
    if (senhaCerta(env, "adm", f.get("chave"))) return entra(env, "adm", "/painel");
    await new Promise((r) => setTimeout(r, 700)); // atrasa quem tenta adivinhar
    return telaSenha({ titulo: "Painel de vendas", acao: "/painel", erro: true });
  }
  if (acao === "sair") return sai("adm", "/painel");
  if (!(await logado(request, env, "adm"))) return telaSenha({ titulo: "Painel de vendas", acao: "/painel" });

  if (acao === "teste") {
    const email = String(f.get("email") || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return volta("Confira o e-mail do teste.");
    try {
      const codigo = "TESTE" + novoId(5);
      const ing = { codigo, nome: "Participante de Teste", teste: true, qr: await conteudoQR(env, codigo) };
      const logo = await logoClaro(env, request.url);
      const pdfs = new Map([[codigo, await pdfIngressos([ing], logo)]]);
      const pedido = { id: "TESTE", teste: true, total: 97, entrega: "retirada", camisas: [{ cor: "rosa", tam: "M" }], comprador: { nome: "Participante de Teste", email, tel: "", cpf: "" } };
      await emailsDoPedido(env, pedido, [ing], pdfs);
      return volta(`Ingresso de teste enviado para ${email}. Olhe também a caixa de spam.`);
    } catch (e) {
      return volta("O envio falhou: " + String(e.message || e).slice(0, 200));
    }
  }
  if (acao === "lembrete") {
    const L = LEMBRETES[f.get("tipo")];
    if (!L) return volta("");
    const para = organizacao(env);
    if (!para.length) return volta("Nenhum e-mail da organização cadastrado (variável NOTIFICAR).");
    try {
      await envia(env, { para, assunto: "[TESTE] " + L.assunto, html: moldura(env, L.titulo, L.corpo("Maria", new URL(request.url).origin)) });
      return volta("Exemplo do lembrete enviado para " + para.join(", ") + ".");
    } catch (e) { return volta("O envio falhou: " + String(e.message || e).slice(0, 200)); }
  }
  if (acao === "aviso-local") {
    if (f.get("confirma") !== "sim") return volta("");
    try {
      const r = await dispara(env, "local-definido", new URL(request.url).origin);
      return volta(`Aviso da nova data e do local: ${r.enviados} e-mail(s) enviado(s)${r.ja ? `, ${r.ja} já tinha(m) recebido` : ""}${r.falhas ? `, ${r.falhas} falha(s) (tente de novo)` : ""}.`);
    } catch (e) { return volta("O envio falhou: " + String(e.message || e).slice(0, 200)); }
  }
  if (acao === "conferir") {
    const r = await confereDevolucoes(env, request.url);
    return volta(`${r.conferidos} venda(s) conferida(s) no Mercado Pago. ${r.devolvidos ? r.devolvidos + " devolvida(s) ou cancelada(s) foram atualizadas." : "Nenhuma devolução nova."}`);
  }
  if (acao === "mov") {
    try {
      const { results: pagos } = await env.DB.prepare("SELECT * FROM pedidos WHERE status = 'pago'").all();
      return volta(await registra(env, f, pagos.concat(await patrociniosPagos(env))), "dinheiro");
    } catch (e) {
      return volta("Não deu para registrar: " + String(e.message || e).slice(0, 200), "dinheiro");
    }
  }
  if (acao === "planilha") {
    try { return volta(await planilhaCompleta(env), "dinheiro"); } catch (e) { return volta("A planilha não respondeu: " + String(e.message || e).slice(0, 200), "dinheiro"); }
  }
  if (acao === "apagar-mov") return volta(await apaga(env, f.get("id")), "dinheiro");
  if (acao === "reenviar") {
    const p = await lePedido(env, String(f.get("id") || "").trim().toUpperCase());
    if (!p || p.status !== "pago") return volta("Pedido não encontrado ou não pago.");
    const ok = await entrega(env, p, request.url);
    return volta(ok ? `E-mails do pedido ${p.id} reenviados.` : "O reenvio falhou. Veja a coluna Erro na planilha de ingressos.");
  }
  return volta("");
}

function volta(msg, ancora) {
  return new Response(null, { status: 303, headers: { Location: "/painel" + (msg ? "?msg=" + encodeURIComponent(msg) : "") + (ancora ? "#" + ancora : ""), "Cache-Control": "no-store" } });
}

async function painel(env, tipo, msg) {
  const { results: todos } = await env.DB.prepare("SELECT * FROM pedidos ORDER BY criado_em").all();
  const pagos = todos.filter((p) => p.status === "pago");
  const { results: ings } = await env.DB.prepare("SELECT i.* FROM ingressos i JOIN pedidos p ON p.id = i.pedido_id WHERE p.status = 'pago' ORDER BY i.nome COLLATE NOCASE").all();
  const porPedido = Object.fromEntries(pagos.map((p) => [p.id, p]));

  const movs = await movimentos(env);
  const pagosMP = pagos.concat(await patrociniosPagos(env)); // dinheiro no Mercado Pago: vendas + patrocínios pagos pelo site
  if (tipo === "dinheiro") return baixa("ame27-dinheiro.csv", planilha(env, pagosMP, movs));
  if (tipo === "patrocinios") {
    const { results } = await env.DB.prepare("SELECT id, criado_em, dados, situacao, cota, valor, aceite, forma_pagamento, pago_em, valor_liquido, length(logo) AS logo_tam FROM patrocinios ORDER BY criado_em").all();
    const linhas = [["Ficha", "Enviada em", "Situação", "Valor (R$)", "Líquido (R$)", "Forma", "Pago em", "Empresa", "Nome na divulgação", "CNPJ ou CPF", "Responsável", "WhatsApp", "Instagram", "E-mail", "Site", "Cidade", "Ramo", "O que vende", "Participação", "Proposta", "Falar por", "Horário", "Mensagem", "Logo enviada", "Termo aceito em"]];
    for (const r of results) {
      const d = JSON.parse(r.dados), a = r.aceite ? JSON.parse(r.aceite) : null;
      linhas.push([r.id, quando(r.criado_em), SIT_PAT[r.situacao] || "Ficha", num(r.valor), num(r.valor_liquido), forma(r.forma_pagamento), quando(r.pago_em), d.empresa, d.divulgacao || "", d.documento || "", d.responsavel, d.whatsapp, d.instagram ? "@" + d.instagram : "", d.email, d.site || "", d.cidade, d.ramos.join(", ") + (d.ramoOutro ? " (" + d.ramoOutro + ")" : ""), d.vende, COTAS[d.cota] || d.cota, d.permuta, d.contatos.join(", "), d.horarios.join(", "), d.mensagem, r.cota ? (r.logo_tam ? "sim" : "não") : "", a ? quando(a.quando) + " por " + a.nome : ""]);
    }
    return baixa("ame27-patrocinios.csv", linhas);
  }
  if (tipo === "camisas") {
    const linhas = [["Pedido", "Comprador", "WhatsApp", "Cor", "Tamanho", "Pago em"]];
    for (const p of pagos) {
      const c = JSON.parse(p.comprador);
      for (const x of JSON.parse(p.camisas)) linhas.push([p.id, c.nome, c.tel, x.cor, x.tam, quando(p.pago_em)]);
    }
    return baixa("ame27-camisas.csv", linhas);
  }
  if (tipo === "ingressos") {
    const linhas = [["Nome", "Nascimento", "Código do ingresso", "Pedido", "Comprador", "WhatsApp de quem comprou", "E-mail de quem comprou", "Pago em", "Entrada", "E-mail enviado", "Erro no e-mail"]];
    for (const i of ings) {
      const p = porPedido[i.pedido_id], c = JSON.parse(p.comprador);
      linhas.push([i.nome, nascBR(i.nasc), "AME27-" + i.codigo, i.pedido_id, c.nome, c.tel, c.email, quando(p.pago_em), quando(i.usado_em), quando(p.emails_em), p.erro_email]);
    }
    return baixa("ame27-ingressos.csv", linhas);
  }
  if (tipo === "pedidos") {
    const linhas = [["Pedido", "Situação", "Comprador", "WhatsApp", "E-mail", "Ingressos", "Camisas", "Valor da venda (R$)", "Taxa Mercado Pago (R$)", "Valor líquido (R$)", "Forma de pagamento", "Pago em"]];
    let b = 0, t = 0, l = 0;
    for (const p of todos.filter((x) => x.status !== "pendente" && x.status !== "recusado")) {
      const c = JSON.parse(p.comprador);
      linhas.push([p.id, p.status, c.nome, c.tel, c.email, p.n_ingressos, JSON.parse(p.camisas).length, num(p.total), num(p.valor_taxa), num(p.valor_liquido), forma(p.forma_pagamento), quando(p.pago_em)]);
      if (p.status === "pago") { b += p.total; t += p.valor_taxa || 0; l += p.valor_liquido != null ? p.valor_liquido : p.total; }
    }
    linhas.push([]);
    linhas.push(["TOTAL DAS VENDAS PAGAS", "", "", "", "", "", "", num(b), num(t), num(l), "", ""]);
    return baixa("ame27-pedidos.csv", linhas);
  }

  const soma = (lista, f) => lista.reduce((s, p) => s + (Number(f(p)) || 0), 0);
  const bruto = soma(pagos, (p) => p.total);
  const taxa = soma(pagos, (p) => p.valor_taxa);
  const liquido = soma(pagos, (p) => (p.valor_liquido != null ? p.valor_liquido : p.total - (p.valor_taxa || 0)));
  // ingressos por faixa de preço (pedidos antigos, de antes da mudança de 02/12/2026, contam pela faixa da quantidade)
  const porFaixa = {};
  for (const p of pagos) if (p.n_ingressos) { const n = faixa(p.n_ingressos).nome || "Individual"; porFaixa[n] = (porFaixa[n] || 0) + p.n_ingressos; }
  const cam = {};
  let nCam = 0;
  for (const p of pagos) for (const x of JSON.parse(p.camisas)) { cam[x.cor + "|" + x.tam] = (cam[x.cor + "|" + x.tam] || 0) + 1; nCam++; }
  const porForma = {};
  for (const p of pagos) { const fm = forma(p.forma_pagamento) || "Outro"; porForma[fm] = porForma[fm] || { n: 0, v: 0 }; porForma[fm].n++; porForma[fm].v += p.valor_liquido != null ? p.valor_liquido : p.total; }
  const pend = todos.filter((p) => p.status === "pendente" && p.mp_pagamento);
  const reemb = todos.filter((p) => p.status === "reembolsado" || p.status === "cancelado");
  const erros = pagos.filter((p) => p.erro_email);
  const entraram = ings.filter((i) => i.usado_em).length;
  let fichas = [];
  try { fichas = (await env.DB.prepare("SELECT id, criado_em, dados, situacao, cota, valor, aceite, forma_pagamento, pago_em, valor_liquido, length(logo) AS logo_tam FROM patrocinios ORDER BY criado_em DESC").all()).results; }
  catch { fichas = (await env.DB.prepare("SELECT id, criado_em, dados FROM patrocinios ORDER BY criado_em DESC").all()).results; }
  const COTA_CURTA = { bronze: "Bronze · R$ 100", prata: "Prata · R$ 200", excelente: "A Mais Excelente · R$ 300", personalizado: "Empresarial", conversar: "Quer conversar", ouro: "Ouro", permuta: "Permuta" };
  const listaFichas = fichas.map((r) => { const d = JSON.parse(r.dados); return `<tr><td>${esc(quando(r.criado_em))}</td><td><b>${esc(d.empresa)}</b><br><small>${esc(d.cidade)}</small></td><td>${esc(d.responsavel)}<br><small><a href="https://wa.me/55${esc(d.whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>${d.instagram ? ` · <a href="https://instagram.com/${encodeURIComponent(d.instagram)}" target="_blank" rel="noopener">@${esc(d.instagram)}</a>` : ""}</small></td><td>${esc(COTA_CURTA[d.cota] || d.cota)}</td><td>${r.situacao === "pago" ? `<b style="color:#137333">Pago</b><br><small>${esc(quando(r.pago_em))}</small>` : r.cota ? esc(SIT_PAT[r.situacao] || "Aguardando pagamento") : "Ficha"}${r.logo_tam ? `<br><small><a href="?logo=${esc(r.id)}" target="_blank" rel="noopener">ver logo</a></small>` : ""}</td></tr>`; }).join("");
  let cupons = [];
  try { cupons = (await env.DB.prepare("SELECT c.codigo, c.nome, c.ativo, COUNT(p.id) AS usos, COALESCE(SUM(p.desconto), 0) AS desc FROM cupons c LEFT JOIN pedidos p ON p.cupom = c.codigo AND p.status = 'pago' GROUP BY c.codigo ORDER BY usos DESC, c.codigo").all()).results; } catch { /* tabela ainda não criada */ }
  const listaCupons = cupons.map((c) => `<tr><td><b>${esc(c.codigo)}</b>${c.ativo ? "" : " <small>(desativado)</small>"}</td><td>${esc(c.nome || "")}</td><td class="r">${c.usos}</td><td class="r">${brl(c.desc)}</td></tr>`).join("");
  let nAviso = 0;
  try { nAviso = await quantos(env, "local-definido"); } catch { /* sem pedidos */ }
  let falhas = [];
  try { falhas = (await env.DB.prepare("SELECT quando, onde, msg FROM falhas ORDER BY quando DESC LIMIT 15").all()).results; } catch { /* tabela ainda não criada */ }
  // funil: visitas e aberturas do pedido são contagens anônimas; "foram ao pagamento" é cada pedido criado
  const { results: cont } = await env.DB.prepare("SELECT tipo, SUM(n) AS n FROM contagens GROUP BY tipo").all();
  const C = Object.fromEntries(cont.map((r) => [r.tipo, r.n]));
  const limite = new Date(Date.now() - 30 * 60000).toISOString();
  const naoConcluiram = todos.filter((p) => (p.status === "pendente" && !p.mp_pagamento && p.criado_em < limite) || p.status === "recusado").reverse();
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "—");
  const etapas = [["Visitas ao site", C.visita || 0], ["Abriram o pedido", C.abriu || 0], ["Foram para o Mercado Pago", todos.length], ["Pagaram", pagos.length]];
  const funil = etapas.map(([n, v], i) => `<tr><td>${n}</td><td class="r">${v}</td><td class="r">${i ? pct(v, etapas[i - 1][1]) + " da etapa anterior" : ""}</td></tr>`).join("");
  const listaNao = naoConcluiram.slice(0, 60).map((p) => {
    const c = JSON.parse(p.comprador), n = JSON.parse(p.camisas).length, tel = String(c.tel || "").replace(/\D/g, "");
    return `<tr><td>${esc(quando(p.criado_em))}</td><td>${esc(c.nome)}</td><td>${tel ? `<a href="https://wa.me/55${tel}" target="_blank" rel="noopener">${esc(c.tel)}</a>` : ""}</td><td>${p.n_ingressos ? p.n_ingressos + " ing." : ""}${p.n_ingressos && n ? " + " : ""}${n ? n + " cam." : ""}</td><td class="r">${brl(p.total)}</td><td>${p.status === "recusado" ? "Pagamento recusado" : "Não pagou"}</td></tr>`;
  }).join("");
  const TAM = ["P", "M", "G", "GG", "XG"];
  const linhaCam = (cor) => `<tr><td>${cor === "rosa" ? "Rosa" : "Marrom"}</td>${TAM.map((t) => `<td>${cam[cor + "|" + t] || "·"}</td>`).join("")}</tr>`;
  const ultimos = pagos.slice(-15).reverse().map((p) => {
    const c = JSON.parse(p.comprador), n = JSON.parse(p.camisas).length;
    return `<tr><td>${esc(quando(p.pago_em))}</td><td>${esc(c.nome)}</td><td>${p.n_ingressos ? p.n_ingressos + " ing." : ""}${p.n_ingressos && n ? " + " : ""}${n ? n + " cam." : ""}</td><td>${esc(forma(p.forma_pagamento))}</td><td class="r">${brl(p.total)}</td><td class="r">${p.valor_liquido != null ? brl(p.valor_liquido) : "—"}</td></tr>`;
  }).join("");
  const listaIng = ings.map((i) => {
    const c = JSON.parse(porPedido[i.pedido_id].comprador);
    return `<tr data-b="${esc((i.nome + " " + c.nome + " " + i.codigo).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase())}"><td>${esc(i.nome)}</td><td>${esc(nascBR(i.nasc))}</td><td>AME27-${esc(i.codigo)}</td><td>${esc(c.nome)}<br><small>${esc(c.tel)}</small></td><td>${i.usado_em ? "✓ " + esc(quando(i.usado_em).slice(11)) : ""}</td></tr>`;
  }).join("");

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Vendas · AME 27</title>
<style>${ESTILO}
main{max-width:980px;margin:0 auto;padding:28px 18px 60px}.sub{opacity:.7;font-size:13px;margin-bottom:20px}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}.top form button{background:none;color:var(--choc);border:1px solid rgba(72,40,28,.3);padding:10px 12px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}
.c{background:var(--paper);padding:16px 16px 14px;box-shadow:0 10px 24px -16px rgba(30,14,8,.35)}
.c b{display:block;font:500 24px/1.1 Helvetica,Arial,sans-serif;margin-top:6px}.c small{opacity:.7;font-size:12.5px}
.c.big{background:var(--choc);color:var(--beach);grid-column:1/-1}
h2{font:400 22px/1.2 Georgia,serif;margin:30px 0 10px}
table{width:100%;border-collapse:collapse;background:var(--paper);font-size:14px}th,td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font-size:11px;letter-spacing:.16em;text-transform:uppercase;font-weight:500}td.r,th.r{text-align:right}td small{opacity:.65}
.wrap{overflow-x:auto}.dl{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.aviso{background:var(--pink);padding:12px 14px;margin:0 0 18px;font-size:14px}.ok{background:#E3EFDF}
.lin{display:flex;gap:8px;margin-top:8px}.lin input{flex:1}.lin button{flex:none}
.scroll{max-height:520px;overflow:auto}${ESTILO_DINHEIRO}
</style></head><body><main>
<div class="top"><div><span class="k">AME 27 · painel da organização</span><h1>Vendas</h1></div><form method="post"><input type="hidden" name="acao" value="sair"><button>Sair</button></form></div>
<div class="sub">Atualizado em ${esc(quando(new Date().toISOString()))}. Recarregue a página para ver as vendas novas.</div>
${msg ? `<p class="aviso ok">${esc(msg)}</p>` : ""}
${erros.length ? `<p class="aviso">${erros.length} pedido(s) pago(s) com falha no envio do e-mail. Veja a coluna "Erro no e-mail" na planilha de ingressos.</p>` : ""}
<div class="grid">
<div class="c big"><small>Valor líquido (já sem a taxa do Mercado Pago)</small><b>${brl(liquido)}</b></div>
<div class="c"><small>Valor das vendas</small><b>${brl(bruto)}</b></div>
<div class="c"><small>Taxas do Mercado Pago</small><b>${brl(taxa)}</b></div>
<div class="c"><small>Pedidos pagos</small><b>${pagos.length}</b></div>
<div class="c"><small>Ingressos vendidos</small><b>${ings.length}</b><small>${["A Mais Excelente", "Trio", "Casadinha", "Individual"].filter((k) => porFaixa[k]).map((k) => `${porFaixa[k]} ${k}`).join(" · ") || "Nenhum ainda"}</small></div>
<div class="c"><small>Camisas vendidas</small><b>${nCam}</b></div>
<div class="c"><small>Já entraram no evento</small><b>${entraram}</b><small>de ${ings.length}</small></div>
<div class="c"><small>Aguardando pagamento (ex.: boleto)</small><b>${pend.length}</b><small>${brl(soma(pend, (p) => p.total))}</small></div>
<div class="c"><small>Devolvidos ou cancelados</small><b>${reemb.length}</b><small>${brl(soma(reemb, (p) => p.total))}</small></div>
</div>
${secaoHtml(env, pagosMP, movs)}
<h2>Funil de vendas</h2><p class="sub" style="margin:0 0 8px">Visitas e aberturas do pedido são contadas sem identificar ninguém.</p>
<div class="wrap"><table><tr><th>Etapa</th><th class="r">Pessoas</th><th class="r">Passaram</th></tr>${funil}</table></div>
<h2>Não concluíram a compra (${naoConcluiram.length})</h2><p class="sub" style="margin:0 0 8px">Foram até o Mercado Pago e não pagaram (há mais de 30 minutos), ou tiveram o pagamento recusado.</p>
<div class="wrap scroll"><table><tr><th>Quando</th><th>Comprador</th><th>WhatsApp</th><th>Itens</th><th class="r">Valor</th><th>Situação</th></tr>${listaNao || '<tr><td colspan="6">Ninguém por enquanto.</td></tr>'}</table></div>
<h2>Cupons de desconto (${cupons.length})</h2><p class="sub" style="margin:0 0 8px">10% nos ingressos, só em compras de exatamente 2 ingressos. Usos contam só pedidos pagos.</p>
<div class="wrap scroll"><table><tr><th>Cupom</th><th>De quem é</th><th class="r">Usos</th><th class="r">Desconto dado</th></tr>${listaCupons || '<tr><td colspan="4">Nenhum cupom cadastrado.</td></tr>'}</table></div>
<h2>Fichas de patrocínio (${fichas.length})</h2>
<div class="wrap scroll"><table><tr><th>Quando</th><th>Empresa</th><th>Responsável</th><th>Participação</th><th>Situação</th></tr>${listaFichas || '<tr><td colspan="5">Nenhuma ficha ainda.</td></tr>'}</table></div>
<div class="dl"><a class="bt" href="?tipo=patrocinios">Baixar fichas completas</a></div>
<h2>Ingressos (${ings.length})</h2>
<input type="search" id="busca" placeholder="Buscar por nome, comprador ou código">
<div class="wrap scroll" style="margin-top:8px"><table id="tIng"><tr><th>Nome</th><th>Nascimento</th><th>Código</th><th>Comprador</th><th>Entrada</th></tr>${listaIng || '<tr><td colspan="5">Nenhum ingresso vendido ainda.</td></tr>'}</table></div>
<h2>Por forma de pagamento</h2><div class="wrap"><table><tr><th>Forma</th><th class="r">Pedidos</th><th class="r">Líquido</th></tr>
${Object.entries(porForma).map(([fm, x]) => `<tr><td>${esc(fm)}</td><td class="r">${x.n}</td><td class="r">${brl(x.v)}</td></tr>`).join("") || '<tr><td colspan="3">Nenhuma venda ainda.</td></tr>'}</table></div>
<h2>Camisas por cor e tamanho</h2><div class="wrap"><table><tr><th>Cor</th>${TAM.map((t) => `<th>${t}</th>`).join("")}</tr>${linhaCam("rosa")}${linhaCam("marrom")}</table></div>
<h2>Últimas vendas</h2><div class="wrap"><table><tr><th>Quando</th><th>Comprador</th><th>Itens</th><th>Forma</th><th class="r">Venda</th><th class="r">Líquido</th></tr>${ultimos || '<tr><td colspan="6">Nenhuma venda ainda.</td></tr>'}</table></div>
<h2>Baixar planilhas</h2><div class="dl"><a class="bt" href="?tipo=pedidos">Pedidos e valores</a><a class="bt" href="?tipo=ingressos">Lista de ingressos</a><a class="bt" href="?tipo=camisas">Camisas</a></div>
<h2>Enviar um ingresso de teste</h2><p class="sub" style="margin:0">Manda o e-mail de confirmação com um ingresso fictício, marcado como teste. Ele não vale entrada.</p>
<form method="post" class="lin"><input type="hidden" name="acao" value="teste"><input type="email" name="email" placeholder="seu@email.com" required><button>Enviar</button></form>
<h2>Erros recentes (${falhas.length})</h2><p class="sub" style="margin:0 0 8px">Se aparecer algo aqui, me mande um print.</p>
<div class="wrap scroll"><table><tr><th>Quando</th><th>Onde</th><th>Detalhe</th></tr>${falhas.map((x) => `<tr><td>${esc(quando(x.quando))}</td><td>${esc(x.onde)}</td><td><small>${esc(String(x.msg).slice(0, 300))}</small></td></tr>`).join("") || '<tr><td colspan="3">Nenhum erro.</td></tr>'}</table></div>
<h2>Aviso da nova data e do local</h2><p class="sub" style="margin:0">E-mail avisando a nova data (6 de março de 2027) e que o AME será no Sotero Cerimonial, para quem já tem ingresso (${nAviso} pessoa(s)). Cada pessoa recebe uma vez só, mesmo se tocar de novo. Veja o exemplo antes:</p>
<div class="dl"><form method="post"><input type="hidden" name="acao" value="lembrete"><input type="hidden" name="tipo" value="local-definido"><button>Mandar exemplo para a organização</button></form>
<form method="post" class="av"><input type="hidden" name="acao" value="aviso-local"><input type="hidden" name="confirma" value="sim"><button>Enviar para quem já comprou</button></form></div>
<h2>Lembretes das camisas</h2><p class="sub" style="margin:0">Saem sozinhos: 05/03 para quem tem ingresso e não pediu camisa; 12/03 e 13/03 para quem comprou camisa. Para ver como ficam, mande um exemplo para a organização:</p>
<div class="dl">${Object.entries({ "ultimo-dia": "05/03 · último dia", "retirada-amanha": "12/03 · retirada amanhã", "retirada-hoje": "13/03 · retirada hoje" }).map(([k, n]) => `<form method="post"><input type="hidden" name="acao" value="lembrete"><input type="hidden" name="tipo" value="${k}"><button>${n}</button></form>`).join("")}</div>
<h2>Conferir devoluções</h2><p class="sub" style="margin:0">Depois de devolver uma venda no Mercado Pago, toque aqui para o painel e a portaria atualizarem na hora.</p>
<form method="post" class="lin"><input type="hidden" name="acao" value="conferir"><button>Conferir no Mercado Pago</button></form>
<h2>Reenviar os e-mails de um pedido</h2>
<form method="post" class="lin"><input type="hidden" name="acao" value="reenviar"><input type="text" name="id" placeholder="Código do pedido (ex.: K2V26JWC8X)" required><button>Reenviar</button></form>
</main>
<script>
var b=document.getElementById("busca"),rs=[].slice.call(document.querySelectorAll("#tIng tr[data-b]"));
b.addEventListener("input",function(){var q=b.value.normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().trim();rs.forEach(function(r){r.style.display=!q||r.getAttribute("data-b").indexOf(q)>=0?"":"none";});});
${SCRIPT_DINHEIRO}
</script></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
