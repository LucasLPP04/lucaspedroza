// GET /api/pedido?id=...: situação do pedido, quando a pessoa volta do Mercado Pago.
import { sincroniza } from "./_lib/pedidos.js";
import { json } from "./_lib/util.js";

export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[0-9A-Z]{10}$/.test(id)) return json({ erro: "Pedido não encontrado." }, 404);
  try {
    const status = await sincroniza(env, id, request.url);
    if (!status) return json({ erro: "Pedido não encontrado." }, 404);
    return json({ status });
  } catch (e) {
    console.error("pedido", e);
    return json({ erro: "Não deu para consultar agora." }, 502);
  }
}
