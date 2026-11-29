// POST /api/checkout: confere o pedido, guarda no banco e devolve o link do Mercado Pago.
import { conferePedido, calcula } from "./_lib/regras.js";
import { criaPreferencia } from "./_lib/mercadopago.js";
import { salvaPedido } from "./_lib/pedidos.js";
import { novoId, json } from "./_lib/util.js";

export async function onRequestPost({ request, env }) {
  let corpo;
  try { corpo = await request.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }

  const v = conferePedido(corpo);
  if (!v.ok) return json({ erro: v.erro }, 400);

  const conta = calcula(v.ingressos.length, v.camisas);
  const pedido = {
    id: novoId(10),
    comprador: v.comprador,
    ingressos: v.ingressos.map((p) => ({ ...p, codigo: novoId(8) })),
    camisas: v.camisas,
    entrega: v.entrega,
    novidades: v.novidades,
    total: conta.total,
  };

  try {
    await salvaPedido(env, pedido);
    const pref = await criaPreferencia(env, pedido, conta);
    await env.DB.prepare("UPDATE pedidos SET mp_preferencia = ? WHERE id = ?").bind(pref.id, pedido.id).run();
    return json({ url: pref.url, pedido: pedido.id });
  } catch (e) {
    console.error("checkout", e);
    return json({ erro: "Não deu para abrir o pagamento agora. Tente de novo em instantes." }, 502);
  }
}
