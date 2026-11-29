// Conversa com a API do Mercado Pago (Checkout Pro).
const API = "https://api.mercadopago.com";

async function mp(env, caminho, opcoes = {}) {
  const r = await fetch((env.MP_API || API) + caminho, {
    ...opcoes,
    headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, "Content-Type": "application/json", ...(opcoes.headers || {}) },
  });
  const texto = await r.text();
  let dados = null;
  try { dados = JSON.parse(texto); } catch { /* resposta sem JSON */ }
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${texto.slice(0, 300)}`);
  return dados;
}

// Cria a preferência de pagamento e devolve o link do checkout.
export async function criaPreferencia(env, pedido, conta) {
  const site = env.SITE_URL.replace(/\/$/, "");
  const itens = [];
  const pk = conta.pk;
  if (pk.ame) itens.push({ id: "combo-ame", title: "Combo A Mais Excelente · 4 ingressos AME 27", quantity: pk.ame, unit_price: 280, currency_id: "BRL" });
  if (pk.casal) itens.push({ id: "combo-casadinha", title: "Combo Casadinha · 2 ingressos AME 27", quantity: pk.casal, unit_price: 170, currency_id: "BRL" });
  if (pk.solo) itens.push({ id: "ingresso", title: "Ingresso AME 27 · 20/03/2027", quantity: pk.solo, unit_price: 97, currency_id: "BRL" });
  if (conta.combos) itens.push({ id: "combo", title: "Combo camisas AME 27 (rosa + marrom)", quantity: conta.combos, unit_price: 120, currency_id: "BRL" });
  if (conta.avulsas) itens.push({ id: "camisa", title: "Camisa AME 27", quantity: conta.avulsas, unit_price: 70, currency_id: "BRL" });

  const c = pedido.comprador;
  const partes = c.nome.split(" ");
  const corpo = {
    items: itens,
    payer: {
      name: partes[0],
      surname: partes.slice(1).join(" "),
      email: c.email,
      identification: { type: "CPF", number: c.cpf },
      phone: { area_code: c.tel.slice(0, 2), number: c.tel.slice(2) },
    },
    external_reference: pedido.id,
    notification_url: `${site}/api/webhook`,
    back_urls: {
      success: `${site}/?pedido=${pedido.id}`,
      pending: `${site}/?pedido=${pedido.id}`,
      failure: `${site}/?pedido=${pedido.id}`,
    },
    auto_return: "approved",
    statement_descriptor: "AME27",
    payment_methods: { installments: 12 },
    metadata: { pedido: pedido.id },
  };
  const pref = await mp(env, "/checkout/preferences", { method: "POST", body: JSON.stringify(corpo), headers: { "X-Idempotency-Key": "pref-" + pedido.id } });
  return { id: pref.id, url: pref.init_point };
}

export function buscaPagamento(env, id) {
  return mp(env, `/v1/payments/${encodeURIComponent(id)}`);
}

// Procura os pagamentos de um pedido (usado quando o aviso do Mercado Pago atrasa).
export async function pagamentosDoPedido(env, pedidoId) {
  const r = await mp(env, `/v1/payments/search?external_reference=${encodeURIComponent(pedidoId)}&sort=date_created&criteria=desc`);
  return (r && r.results) || [];
}
