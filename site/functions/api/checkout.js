// POST /api/checkout: confere o pedido, guarda no banco e devolve o link do Mercado Pago.
import { conferePedido, calcula } from "./_lib/regras.js";
import { criaPreferencia } from "./_lib/mercadopago.js";
import { salvaPedido, registraFalha } from "./_lib/pedidos.js";
import { novoId, json, assinatura } from "./_lib/util.js";
import { achaCupom } from "./cupom.js";

// lotação do Sotero Cerimonial; dá para mudar na Cloudflare com a variável LOTACAO
const LOTACAO_PADRAO = 130, RESERVA_MIN = 30;
async function cabe(env, n) {
  const max = Number(env.LOTACAO) > 0 ? Number(env.LOTACAO) : LOTACAO_PADRAO;
  const desde = new Date(Date.now() - RESERVA_MIN * 60000).toISOString();
  const r = await env.DB.prepare("SELECT COALESCE(SUM(n_ingressos), 0) AS n FROM pedidos WHERE status = 'pago' OR (status = 'pendente' AND criado_em > ?)").bind(desde).first();
  return (r ? r.n : 0) + n <= max;
}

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

  // lotação do espaço (não aparece no site): conta os ingressos pagos e os pedidos abertos há pouco
  if (v.ingressos.length && !(await cabe(env, v.ingressos.length))) {
    return json({ erro: "Não há mais ingressos disponíveis para essa quantidade. Tente uma quantidade menor ou fale com a gente no WhatsApp (71) 98638-4948." }, 409);
  }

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
