// Relatórios da organização (todos pedem a senha ADMIN_KEY em ?chave=...)
// GET /api/relatorio?chave=...                 painel com o resumo das vendas (abre no celular)
// GET /api/relatorio?chave=...&tipo=pedidos    planilha: um pedido por linha, com taxa e valor líquido
// GET /api/relatorio?chave=...&tipo=ingressos  planilha: uma pessoa por linha
// GET /api/relatorio?chave=...&tipo=camisas    planilha: uma camisa por linha, para a produção
// POST /api/relatorio?chave=...&reenviar=ID    manda de novo os e-mails de um pedido pago
import { lePedido, entrega } from "./_lib/pedidos.js";
import { pacotes } from "./_lib/regras.js";
import { brl } from "./_lib/util.js";

function autorizado(request, env) {
  const chave = new URL(request.url).searchParams.get("chave") || "";
  return env.ADMIN_KEY && chave.length >= 16 && chave === env.ADMIN_KEY;
}

const cel = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
const csv = (linhas) => "﻿" + linhas.map((l) => l.map(cel).join(";")).join("\r\n");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const FORMA = { bank_transfer: "Pix", credit_card: "Cartão de crédito", debit_card: "Cartão de débito", ticket: "Boleto", account_money: "Saldo Mercado Pago", prepaid_card: "Cartão pré-pago" };
const forma = (f) => FORMA[f] || f || "";
const num = (v) => (v == null || v === "" ? "" : Number(v).toFixed(2).replace(".", ","));
// data e hora no horário da Bahia
const quando = (iso) => { if (!iso) return ""; const d = new Date(new Date(iso).getTime() - 3 * 3600000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`; };

function baixa(nome, linhas) {
  return new Response(csv(linhas), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nome}"`, "Cache-Control": "no-store" } });
}

export async function onRequestGet({ request, env }) {
  if (!autorizado(request, env)) return new Response("Não autorizado", { status: 401 });
  const url = new URL(request.url);
  const tipo = url.searchParams.get("tipo");
  const { results: todos } = await env.DB.prepare("SELECT * FROM pedidos ORDER BY criado_em").all();
  const pagos = todos.filter((p) => p.status === "pago");

  if (tipo === "camisas") {
    const linhas = [["Pedido", "Comprador", "WhatsApp", "Cor", "Tamanho", "Pago em"]];
    for (const p of pagos) {
      const c = JSON.parse(p.comprador);
      for (const x of JSON.parse(p.camisas)) linhas.push([p.id, c.nome, c.tel, x.cor, x.tam, quando(p.pago_em)]);
    }
    return baixa("ame27-camisas.csv", linhas);
  }

  if (tipo === "ingressos") {
    const linhas = [["Pedido", "Código do ingresso", "Nome", "Nascimento", "Comprador", "WhatsApp de quem comprou", "E-mail de quem comprou", "Pago em", "E-mail enviado", "Erro"]];
    const { results: ings } = await env.DB.prepare("SELECT i.* FROM ingressos i JOIN pedidos p ON p.id = i.pedido_id WHERE p.status = 'pago' ORDER BY i.nome").all();
    const porPedido = Object.fromEntries(pagos.map((p) => [p.id, p]));
    for (const i of ings) {
      const p = porPedido[i.pedido_id], c = JSON.parse(p.comprador);
      linhas.push([i.pedido_id, "AME27-" + i.codigo, i.nome, i.nasc, c.nome, c.tel, c.email, quando(p.pago_em), quando(p.emails_em), p.erro_email]);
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

  // ----- painel
  const soma = (lista, f) => lista.reduce((s, p) => s + (Number(f(p)) || 0), 0);
  const bruto = soma(pagos, (p) => p.total);
  const taxa = soma(pagos, (p) => p.valor_taxa);
  const liquido = soma(pagos, (p) => (p.valor_liquido != null ? p.valor_liquido : p.total - (p.valor_taxa || 0)));
  const nIng = soma(pagos, (p) => p.n_ingressos);
  const pk = { ame: 0, casal: 0, solo: 0 };
  for (const p of pagos) { const k = pacotes(p.n_ingressos); pk.ame += k.ame; pk.casal += k.casal; pk.solo += k.solo; }
  const cam = {};
  let nCam = 0;
  for (const p of pagos) for (const x of JSON.parse(p.camisas)) { cam[x.cor + "|" + x.tam] = (cam[x.cor + "|" + x.tam] || 0) + 1; nCam++; }
  const porForma = {};
  for (const p of pagos) { const f = forma(p.forma_pagamento) || "Outro"; porForma[f] = porForma[f] || { n: 0, v: 0 }; porForma[f].n++; porForma[f].v += p.valor_liquido != null ? p.valor_liquido : p.total; }
  const pend = todos.filter((p) => p.status === "pendente" && p.mp_pagamento); // pagamento iniciado (ex.: boleto) e ainda não aprovado
  const reemb = todos.filter((p) => p.status === "reembolsado" || p.status === "cancelado");
  const erros = pagos.filter((p) => p.erro_email);
  const k = encodeURIComponent(url.searchParams.get("chave"));
  const TAM = ["P", "M", "G", "GG", "XG"];
  const linhaCam = (cor) => `<tr><td>${cor === "rosa" ? "Rosa" : "Marrom"}</td>${TAM.map((t) => `<td>${cam[cor + "|" + t] || "·"}</td>`).join("")}</tr>`;
  const ultimos = pagos.slice(-15).reverse().map((p) => {
    const c = JSON.parse(p.comprador), n = JSON.parse(p.camisas).length;
    return `<tr><td>${esc(quando(p.pago_em))}</td><td>${esc(c.nome)}</td><td>${p.n_ingressos ? p.n_ingressos + " ing." : ""}${p.n_ingressos && n ? " + " : ""}${n ? n + " cam." : ""}</td><td>${esc(forma(p.forma_pagamento))}</td><td class="r">${brl(p.total)}</td><td class="r">${p.valor_liquido != null ? brl(p.valor_liquido) : "—"}</td></tr>`;
  }).join("");

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Vendas · AME 27</title>
<style>
:root{--choc:#48281C;--beach:#F5F1E6;--paper:#FBF8F2;--pink:#F3C9D5;--line:rgba(72,40,28,.15)}
*{box-sizing:border-box}body{margin:0;background:var(--beach);color:var(--choc);font:15px/1.5 Helvetica,Arial,sans-serif}
main{max-width:980px;margin:0 auto;padding:28px 18px 60px}
h1{font:400 34px/1.1 Georgia,serif;margin:6px 0 4px}.k{font-size:11px;letter-spacing:.24em;text-transform:uppercase;opacity:.7}
.sub{opacity:.7;font-size:13px;margin-bottom:24px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}.grid+h2{margin-top:30px}
.c{background:var(--paper);padding:18px 18px 16px;box-shadow:0 10px 24px -16px rgba(30,14,8,.35)}
.c b{display:block;font:500 24px/1.1 Helvetica,Arial,sans-serif;margin-top:6px}.c.big{grid-column:1/-1}.c small{opacity:.7;font-size:12.5px}
.c.big{background:var(--choc);color:var(--beach)}
h2{font:400 22px/1.2 Georgia,serif;margin:30px 0 10px}
table{width:100%;border-collapse:collapse;background:var(--paper);font-size:14px}th,td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left}
th{font-size:11px;letter-spacing:.16em;text-transform:uppercase;font-weight:500}td.r,th.r{text-align:right}
.wrap{overflow-x:auto}.dl{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.dl a{background:var(--choc);color:var(--beach);text-decoration:none;padding:12px 14px;font-size:12px;letter-spacing:.12em;text-transform:uppercase}
.aviso{background:var(--pink);padding:12px 14px;margin:0 0 18px;font-size:14px}
</style></head><body><main>
<span class="k">AME 27 · painel da organização</span><h1>Vendas</h1><div class="sub">Atualizado em ${esc(quando(new Date().toISOString()))}. Recarregue a página para ver as vendas novas.</div>
${erros.length ? `<p class="aviso">${erros.length} pedido(s) pago(s) com falha no envio do e-mail. Veja a coluna "Erro" na planilha de ingressos e me avise.</p>` : ""}
<div class="grid">
<div class="c big"><small>Valor líquido (já sem a taxa do Mercado Pago)</small><b>${brl(liquido)}</b></div>
<div class="c"><small>Valor das vendas</small><b>${brl(bruto)}</b></div>
<div class="c"><small>Taxas do Mercado Pago</small><b>${brl(taxa)}</b></div>
<div class="c"><small>Pedidos pagos</small><b>${pagos.length}</b></div>
</div>
<div class="grid">
<div class="c"><small>Ingressos vendidos</small><b>${nIng}</b><small>${pk.ame} A Mais Excelente · ${pk.casal} Casadinha · ${pk.solo} avulso(s)</small></div>
<div class="c"><small>Camisas vendidas</small><b>${nCam}</b></div>
<div class="c"><small>Aguardando pagamento (ex.: boleto)</small><b>${pend.length}</b><small>${brl(soma(pend, (p) => p.total))}</small></div>
<div class="c"><small>Devolvidos ou cancelados</small><b>${reemb.length}</b><small>${brl(soma(reemb, (p) => p.total))}</small></div>
</div>
<h2>Por forma de pagamento</h2><div class="wrap"><table><tr><th>Forma</th><th class="r">Pedidos</th><th class="r">Líquido</th></tr>
${Object.entries(porForma).map(([f, x]) => `<tr><td>${esc(f)}</td><td class="r">${x.n}</td><td class="r">${brl(x.v)}</td></tr>`).join("") || '<tr><td colspan="3">Nenhuma venda ainda.</td></tr>'}</table></div>
<h2>Camisas por cor e tamanho</h2><div class="wrap"><table><tr><th>Cor</th>${TAM.map((t) => `<th>${t}</th>`).join("")}</tr>${linhaCam("rosa")}${linhaCam("marrom")}</table></div>
<h2>Últimas vendas</h2><div class="wrap"><table><tr><th>Quando</th><th>Comprador</th><th>Itens</th><th>Forma</th><th class="r">Venda</th><th class="r">Líquido</th></tr>${ultimos || '<tr><td colspan="6">Nenhuma venda ainda.</td></tr>'}</table></div>
<h2>Baixar planilhas</h2><div class="dl"><a href="?chave=${k}&tipo=pedidos">Pedidos e valores</a><a href="?chave=${k}&tipo=ingressos">Lista de ingressos</a><a href="?chave=${k}&tipo=camisas">Camisas</a></div>
</main></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

export async function onRequestPost({ request, env }) {
  if (!autorizado(request, env)) return new Response("Não autorizado", { status: 401 });
  const id = new URL(request.url).searchParams.get("reenviar") || "";
  const p = await lePedido(env, id);
  if (!p || p.status !== "pago") return new Response("Pedido não encontrado ou não pago", { status: 404 });
  const ok = await entrega(env, p, request.url);
  return new Response(ok ? "E-mails reenviados" : "Falhou: veja a coluna Erro no relatório", { status: ok ? 200 : 502 });
}
