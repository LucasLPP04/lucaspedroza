// GET /api/relatorio?chave=...            planilha (CSV) dos pedidos pagos, para a organização
// GET /api/relatorio?chave=...&tipo=camisas  só as camisas, para a produção
// POST /api/relatorio?chave=...&reenviar=ID  manda de novo os e-mails de um pedido pago
import { lePedido, entrega } from "./_lib/pedidos.js";

function autorizado(request, env) {
  const chave = new URL(request.url).searchParams.get("chave") || "";
  return env.ADMIN_KEY && chave.length >= 16 && chave === env.ADMIN_KEY;
}

const cel = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
const csv = (linhas) => "﻿" + linhas.map((l) => l.map(cel).join(";")).join("\r\n");

export async function onRequestGet({ request, env }) {
  if (!autorizado(request, env)) return new Response("Não autorizado", { status: 401 });
  const tipo = new URL(request.url).searchParams.get("tipo");
  const { results: pedidos } = await env.DB.prepare("SELECT * FROM pedidos WHERE status = 'pago' ORDER BY pago_em").all();
  let linhas;
  if (tipo === "camisas") {
    linhas = [["Pedido", "Comprador", "WhatsApp", "Cor", "Tamanho", "Entrega", "Pago em"]];
    for (const p of pedidos) {
      const c = JSON.parse(p.comprador);
      for (const x of JSON.parse(p.camisas)) linhas.push([p.id, c.nome, c.tel, x.cor, x.tam, p.entrega === "uber" ? "Uber Flash" : "Barbearia", p.pago_em]);
    }
  } else {
    linhas = [["Pedido", "Código do ingresso", "Nome", "CPF", "Nascimento", "WhatsApp", "E-mail", "Comprador", "Total do pedido", "Forma", "Pago em", "E-mail enviado", "Erro"]];
    const { results: ings } = await env.DB.prepare("SELECT i.* FROM ingressos i JOIN pedidos p ON p.id = i.pedido_id WHERE p.status = 'pago' ORDER BY i.nome").all();
    const porPedido = Object.fromEntries(pedidos.map((p) => [p.id, p]));
    for (const i of ings) {
      const p = porPedido[i.pedido_id];
      linhas.push([i.pedido_id, "AME27-" + i.codigo, i.nome, i.cpf, i.nasc, i.tel, i.email, JSON.parse(p.comprador).nome, p.total, p.forma_pagamento, p.pago_em, p.emails_em, p.erro_email]);
    }
  }
  return new Response(csv(linhas), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="ame27-${tipo || "ingressos"}.csv"`, "Cache-Control": "no-store" } });
}

export async function onRequestPost({ request, env }) {
  if (!autorizado(request, env)) return new Response("Não autorizado", { status: 401 });
  const id = new URL(request.url).searchParams.get("reenviar") || "";
  const p = await lePedido(env, id);
  if (!p || p.status !== "pago") return new Response("Pedido não encontrado ou não pago", { status: 404 });
  const ok = await entrega(env, p, request.url);
  return new Response(ok ? "E-mails reenviados" : "Falhou: veja a coluna Erro no relatório", { status: ok ? 200 : 502 });
}
