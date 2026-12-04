// Extrato do dinheiro do evento: cada venda (valor líquido), devolução, outra entrada, gasto e retirada.
// É a mesma lista usada na tela de saldo (/saldo) e na planilha do Google (planilha.js).
import { resumo, movimentos, reserva, patrociniosPagos } from "./dinheiro.js";

const r2 = (v) => Math.round(v * 100) / 100;
// data no horário da Bahia (AAAA-MM-DD)
export const diaBahia = (iso) => (iso ? new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10) : "");
const liq = (p) => (p.valor_liquido != null ? p.valor_liquido : p.total - (p.valor_taxa || 0));

function itensDe(p) {
  const n = JSON.parse(p.camisas || "[]").length;
  return [p.n_ingressos ? `${p.n_ingressos} ingresso${p.n_ingressos > 1 ? "s" : ""}` : "", n ? `${n} camisa${n > 1 ? "s" : ""}` : ""].filter(Boolean).join(" + ");
}

/** @param comApagados inclui movimentos apagados (a planilha marca como "Apagado") */
export async function extrato(env, { comApagados = false } = {}) {
  const { results: peds } = await env.DB.prepare("SELECT * FROM pedidos WHERE pago_em IS NOT NULL AND status IN ('pago', 'reembolsado', 'cancelado') ORDER BY pago_em").all();
  const L = [];
  for (const p of peds) {
    const c = JSON.parse(p.comprador || "{}");
    const quem = String(c.nome || "").split(" ").filter(Boolean);
    const nome = quem.length > 1 ? quem[0] + " " + quem[quem.length - 1] : quem[0] || "";
    L.push({ id: "V-" + p.id, quando: p.pago_em, data: diaBahia(p.pago_em), tipo: "Venda", descricao: `Venda no site · ${itensDe(p)} · ${nome}`, categoria: "Ingressos e camisas", quem: "", conta: p.conta || "Lucas", valor: r2(liq(p)), situacao: "Ok" });
    if (p.status !== "pago") {
      const q = p.devolvido_em || p.pago_em;
      L.push({ id: "D-" + p.id, quando: q, data: diaBahia(q), tipo: "Devolução", descricao: `Devolução · pedido ${p.id} · ${nome}`, categoria: "Devoluções", quem: "", conta: p.conta || "Lucas", valor: -r2(liq(p)), situacao: "Ok" });
    }
  }
  // patrocínios pagos pelo site
  try {
    const { results: pats } = await env.DB.prepare("SELECT id, cota, valor, valor_liquido, pago_em, conta, situacao, dados FROM patrocinios WHERE pago_em IS NOT NULL AND situacao IN ('pago', 'devolvido') ORDER BY pago_em").all();
    const NOME = { bronze: "Bronze", prata: "Prata", excelente: "A Mais Excelente" };
    for (const r of pats) {
      const emp = JSON.parse(r.dados || "{}").empresa || "";
      const v = r2(r.valor_liquido != null ? r.valor_liquido : r.valor);
      L.push({ id: "P-" + r.id, quando: r.pago_em, data: diaBahia(r.pago_em), tipo: "Entrada", descricao: `Patrocínio ${NOME[r.cota] || r.cota} · ${emp}`, categoria: "Patrocínio pelo site", quem: "", conta: r.conta || "Lucas", valor: v, situacao: r.situacao === "pago" ? "Ok" : "Apagado" });
    }
  } catch { /* colunas novas ainda não criadas */ }
  let movs = await movimentos(env);
  if (comApagados) {
    try { movs = (await env.DB.prepare("SELECT id, criado_em, data, tipo, valor, descricao, categoria, fornecedor, forma, conta, quem, nota_nome, nota_tipo, length(nota) AS nota_tam, apagado_em FROM movimentos ORDER BY data, criado_em").all()).results; } catch { /* sem tabela */ }
  }
  const TIPO = { gasto: "Gasto", entrada: "Entrada", retirada: "Retirada", volta: "Retirada" }; // a sobra que volta é uma retirada ao contrário (cinza, não muda o saldo)
  for (const m of movs) {
    L.push({
      id: "M-" + m.id, mid: m.id, quando: m.data + "T12:00:00.000Z", criado: m.criado_em, data: m.data, tipo: TIPO[m.tipo] || m.tipo,
      descricao: m.descricao + (m.fornecedor ? " · " + m.fornecedor : "") + (m.tipo === "retirada" ? ` · da conta ${m.conta || "Lucas"} para o caixa` : m.tipo === "volta" ? ` · do caixa de volta para a conta ${m.conta || "Lucas"}` : ""),
      categoria: m.tipo === "gasto" ? m.categoria || "Outros" : m.tipo === "retirada" || m.tipo === "volta" ? "Transferência" : "Outras entradas",
      quem: m.quem || "", conta: m.conta || "", valor: m.tipo === "gasto" || m.tipo === "volta" ? -r2(m.valor) : r2(m.valor), forma: m.forma || "",
      temNota: !!m.nota_tam, situacao: m.apagado_em ? "Apagado" : "Ok",
    });
  }
  L.sort((a, b) => (a.data + (a.criado || a.quando)).localeCompare(b.data + (b.criado || b.quando)));
  return L;
}

// Os números da tela de saldo e do topo da planilha (mesma conta nos dois lugares).
export async function numeros(env) {
  const L = (await extrato(env)).filter((x) => x.situacao === "Ok");
  const soma = (t) => r2(L.filter((x) => x.tipo === t).reduce((s, x) => s + x.valor, 0));
  const vendas = soma("Venda"), devolucoes = soma("Devolução"), entradas = soma("Entrada"), gastos = -soma("Gasto");
  const { results: pagos } = await env.DB.prepare("SELECT * FROM pedidos WHERE status = 'pago'").all();
  const res = resumo(env, pagos.concat(await patrociniosPagos(env)), await movimentos(env));
  const entrou = r2(vendas + entradas);
  const saldo = r2(entrou + devolucoes - gastos);
  const guardar = r2((vendas + devolucoes) * reserva(env));
  return {
    L, R: reserva(env), entrou, vendas, entradas, devolucoes, gastos, saldo, guardar, aLiberar: res.aLiberar,
    disponivel: r2(saldo - guardar - res.aLiberar), pode: res.pode, emCaixa: res.emCaixa, porConta: res.porConta,
  };
}
