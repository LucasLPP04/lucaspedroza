// POST /api/webhook: aviso do Mercado Pago. O pagamento é sempre consultado de novo na API
// com a nossa chave, então um aviso falso não consegue aprovar nada.
import { processaAviso, registraFalha } from "./_lib/pedidos.js";

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  let corpo = {};
  try { corpo = await request.json(); } catch { /* aviso sem corpo */ }
  const tipo = corpo.type || corpo.topic || url.searchParams.get("type") || url.searchParams.get("topic") || (String(corpo.action || "").startsWith("payment.") ? "payment" : "");
  const id = (corpo.data && corpo.data.id) || url.searchParams.get("data.id") || url.searchParams.get("id");

  if (tipo === "payment" && id) {
    try {
      await processaAviso(env, id, request.url);
    } catch (e) {
      await registraFalha(env, "aviso do Mercado Pago " + id, e);
      return new Response("erro", { status: 500 }); // o Mercado Pago tenta de novo depois
    }
  }
  return new Response("ok");
}

export const onRequestGet = () => new Response("ok");
