// POST /api/checkout: confere o pedido, guarda no banco e devolve o link do Mercado Pago.
import { conferePedido, calcula } from "./_lib/regras.js";
import { criaPreferencia } from "./_lib/mercadopago.js";
import { salvaPedido, registraFalha } from "./_lib/pedidos.js";
import { novoId, json, assinatura } from "./_lib/util.js";
import { achaCupom } from "./cupom.js";

// no máximo 8 pedidos a cada 10 minutos vindos do mesmo lugar (contra robôs e pedidos falsos em massa)
const LIMITE = 8, JANELA_MIN = 10;

export async function onRequestPost(ctx) {
  try {
    return await checkout(ctx);
  } catch (e) {
    await registraFalha(ctx.env, "checkout", e);
    return json({ erro: "Não deu para abrir o pagamento agora. Tente de novo em instantes." }, 502);
  }
}

async function checkout({ request, env }) {
  if (!env.MP_ACCESS_TOKEN) return json({ erro: "As vendas abrem em breve. Acompanhe no Instagram @amexcelente." }, 503);
  if (Number(request.headers.get("content-length") || 0) > 100000) return json({ erro: "Pedido grande demais." }, 413);
  let corpo;
  try { corpo = await request.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }

  // o endereço de quem pede é guardado só como código embaralhado, nunca o endereço em si
  const origem = await assinatura(env.TICKET_SECRET, "ip:" + (request.headers.get("cf-connecting-ip") || "local"));
  const desde = new Date(Date.now() - JANELA_MIN * 60000).toISOString();
  const recentes = await env.DB.prepare("SELECT COUNT(*) AS n FROM pedidos WHERE origem = ? AND criado_em > ?").bind(origem, desde).first();
  if (recentes && recentes.n >= LIMITE) return json({ erro: "Muitas tentativas seguidas. Espere alguns minutos e tente de novo." }, 429);

  const v = conferePedido(corpo);
  if (!v.ok) return json({ erro: v.erro }, 400);

  // cupom de desconto (os códigos ficam só no banco)
  let cupom = null;
  if (corpo.cupom) {
    cupom = await achaCupom(env, corpo.cupom);
    if (!cupom) return json({ erro: "Cupom inválido. Confira o código ou finalize sem ele." }, 400);
    if (v.ingressos.length !== cupom.ingressos) return json({ erro: `Esse cupom vale só para a compra de ${cupom.ingressos} ingressos.` }, 400);
  }
  const conta = calcula(v.ingressos.length, v.camisas, cupom);
  const pedido = {
    id: novoId(10),
    comprador: v.comprador,
    ingressos: v.ingressos.map((p) => ({ ...p, codigo: novoId(8) })),
    camisas: v.camisas,
    entrega: v.entrega,
    novidades: v.novidades,
    total: conta.total,
    origem,
    cupom: conta.cupom,
    desconto: conta.desconto,
  };

  try {
    await salvaPedido(env, pedido);
    const pref = await criaPreferencia(env, pedido, conta);
    await env.DB.prepare("UPDATE pedidos SET mp_preferencia = ? WHERE id = ?").bind(pref.id, pedido.id).run();
    return json({ url: pref.url, pedido: pedido.id });
  } catch (e) {
    await registraFalha(env, "checkout " + pedido.id, e);
    return json({ erro: "Não deu para abrir o pagamento agora. Tente de novo em instantes." }, 502);
  }
}
