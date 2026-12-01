// Conversa com a API do Mercado Pago (Checkout Pro).
const API = "https://api.mercadopago.com";

// Contas do Mercado Pago. A principal (MP_ACCESS_TOKEN) recebe as vendas novas.
// Depois de uma troca de conta, a anterior fica em MP_ACCESS_TOKEN_ANTIGO, só para consultar
// e conferir devoluções das vendas que caíram nela.
export const nomeContaAtual = (env) => env.MP_CONTA_NOME || "Lucas";
export function contas(env) {
  const l = [{ nome: nomeContaAtual(env), token: env.MP_ACCESS_TOKEN }];
  if (env.MP_ACCESS_TOKEN_ANTIGO) l.push({ nome: env.MP_CONTA_ANTIGA_NOME || "Lucas", token: env.MP_ACCESS_TOKEN_ANTIGO });
  return l.filter((c) => c.token);
}
// a conta preferida primeiro (a do pedido, quando se sabe)
function ordem(env, preferida) {
  const l = contas(env);
  return preferida ? l.filter((c) => c.nome === preferida).concat(l.filter((c) => c.nome !== preferida)) : l;
}

async function mp(env, caminho, opcoes = {}, token = env.MP_ACCESS_TOKEN) {
  const r = await fetch((env.MP_API || API) + caminho, {
    ...opcoes,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(opcoes.headers || {}) },
  });
  const texto = await r.text();
  let dados = null;
  try { dados = JSON.parse(texto); } catch { /* resposta sem JSON */ }
  if (!r.ok) { const e = new Error(`Mercado Pago ${r.status}: ${texto.slice(0, 300)}`); e.status = r.status; throw e; }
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

// Preferência de pagamento de uma cota de patrocínio: sempre à vista (sem parcelamento).
export async function criaPreferenciaPatrocinio(env, { id, titulo, valor, empresa, email, documento, responsavel }) {
  const site = env.SITE_URL.replace(/\/$/, "");
  const partes = String(responsavel || empresa).split(" ");
  const corpo = {
    items: [{ id: "patrocinio", title: titulo, quantity: 1, unit_price: valor, currency_id: "BRL" }],
    payer: { name: partes[0], surname: partes.slice(1).join(" "), email, identification: { type: documento.length === 14 ? "CNPJ" : "CPF", number: documento } },
    external_reference: "PAT-" + id,
    notification_url: `${site}/api/webhook`,
    back_urls: { success: `${site}/patrocinio/?p=${id}`, pending: `${site}/patrocinio/?p=${id}`, failure: `${site}/patrocinio/?p=${id}` },
    auto_return: "approved",
    statement_descriptor: "AME27",
    payment_methods: { installments: 1, default_installments: 1 },
    metadata: { patrocinio: id },
  };
  const pref = await mp(env, "/checkout/preferences", { method: "POST", body: JSON.stringify(corpo), headers: { "X-Idempotency-Key": "pat-" + id } });
  return { id: pref.id, url: pref.init_point };
}

// Procura o pagamento em cada conta (o aviso do Mercado Pago não diz de qual conta ele é).
export async function buscaPagamento(env, id, preferida) {
  const l = ordem(env, preferida);
  for (let i = 0; i < l.length; i++) {
    try {
      const pg = await mp(env, `/v1/payments/${encodeURIComponent(id)}`, {}, l[i].token);
      if (pg) pg._conta = l[i].nome;
      return pg;
    } catch (e) {
      if (i === l.length - 1 || ![401, 403, 404].includes(e.status)) throw e;
    }
  }
}

// Procura os pagamentos de um pedido (usado quando o aviso do Mercado Pago atrasa).
export async function pagamentosDoPedido(env, pedidoId, preferida) {
  for (const c of ordem(env, preferida)) {
    const r = await mp(env, `/v1/payments/search?external_reference=${encodeURIComponent(pedidoId)}&sort=date_created&criteria=desc`, {}, c.token);
    const l = (r && r.results) || [];
    if (l.length) return l.map((pg) => ({ ...pg, _conta: c.nome }));
  }
  return [];
}
