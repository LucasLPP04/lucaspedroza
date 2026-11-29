// POST /api/portaria: conferência dos ingressos na entrada (precisa estar logado em /portaria).
//   { acao: "ler", qr }          lê o QR code: libera, avisa se já entrou ou se é inválido
//   { acao: "buscar", q }        procura pelo nome (para quem chegou sem o QR code)
//   { acao: "liberar", codigo }  libera a entrada pelo código (depois de conferir o documento)
//   { acao: "desfazer", codigo } desfaz uma entrada marcada por engano
//   { acao: "contagem" }         quantas pessoas já entraram
import { assinatura, json, agoraISO } from "./_lib/util.js";
import { logado } from "./_lib/sessao.js";

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const hora = (iso) => (iso ? new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(11, 16) : "");
function idade(nasc) {
  const [y, m, d] = String(nasc || "").split("-").map(Number);
  if (!y) return null;
  const h = new Date(Date.now() - 3 * 3600000);
  let a = h.getUTCFullYear() - y;
  if (h.getUTCMonth() + 1 < m || (h.getUTCMonth() + 1 === m && h.getUTCDate() < d)) a--;
  return a;
}

async function ingresso(env, codigo) {
  return env.DB.prepare("SELECT i.codigo, i.nome, i.nasc, i.usado_em, p.status, p.comprador FROM ingressos i JOIN pedidos p ON p.id = i.pedido_id WHERE i.codigo = ?").bind(codigo).first();
}

async function libera(env, codigo) {
  const i = await ingresso(env, codigo);
  if (!i) return { r: "invalido", msg: "Ingresso não encontrado." };
  const base = { nome: i.nome, idade: idade(i.nasc), codigo: i.codigo, comprador: JSON.parse(i.comprador).nome };
  if (i.status !== "pago") return { r: "invalido", msg: i.status === "reembolsado" || i.status === "cancelado" ? "Ingresso cancelado: o pedido foi devolvido." : "O pagamento deste ingresso não foi aprovado.", ...base };
  const agora = agoraISO();
  const up = await env.DB.prepare("UPDATE ingressos SET usado_em = ? WHERE codigo = ? AND usado_em IS NULL").bind(agora, codigo).run();
  if (up.meta && up.meta.changes === 1) return { r: "ok", msg: "Entrada liberada", hora: hora(agora), ...base };
  return { r: "usado", msg: `Já entrou às ${hora(i.usado_em)}`, hora: hora(i.usado_em), ...base };
}

export async function onRequestPost({ request, env }) {
  if (!(await logado(request, env, "port"))) return json({ r: "sair", msg: "Entre com a senha da portaria." }, 401);
  let b = {};
  try { b = await request.json(); } catch { return json({ r: "invalido", msg: "Pedido inválido." }, 400); }

  if (b.acao === "ler") {
    const m = /^AME27\.([0-9A-Z]{5,16})\.([0-9A-F]{16})$/.exec(String(b.qr || "").trim());
    if (!m) return json({ r: "invalido", msg: "Este QR code não é um ingresso do AME 27." });
    if (m[2] !== (await assinatura(env.TICKET_SECRET, m[1]))) return json({ r: "invalido", msg: "QR code falso ou alterado." });
    if (m[1].startsWith("TESTE")) return json({ r: "teste", msg: "Ingresso de teste: a leitura funcionou, mas ele não vale entrada.", nome: "Participante de Teste", codigo: m[1] });
    return json(await libera(env, m[1]));
  }
  if (b.acao === "liberar") return json(await libera(env, String(b.codigo || "").toUpperCase()));
  if (b.acao === "desfazer") {
    await env.DB.prepare("UPDATE ingressos SET usado_em = NULL WHERE codigo = ?").bind(String(b.codigo || "").toUpperCase()).run();
    return json({ r: "desfeito", msg: "Entrada desfeita." });
  }
  if (b.acao === "buscar") {
    const q = norm(b.q);
    if (q.length < 2) return json({ r: "lista", itens: [] });
    const { results } = await env.DB.prepare("SELECT i.codigo, i.nome, i.nasc, i.usado_em, p.comprador FROM ingressos i JOIN pedidos p ON p.id = i.pedido_id WHERE p.status = 'pago'").all();
    const itens = results
      .filter((i) => norm(i.nome).includes(q) || norm(JSON.parse(i.comprador).nome).includes(q) || i.codigo.toLowerCase().includes(q))
      .slice(0, 20)
      .map((i) => ({ codigo: i.codigo, nome: i.nome, idade: idade(i.nasc), comprador: JSON.parse(i.comprador).nome, entrou: i.usado_em ? hora(i.usado_em) : "" }));
    return json({ r: "lista", itens });
  }
  if (b.acao === "contagem") {
    const c = await env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN i.usado_em IS NOT NULL THEN 1 ELSE 0 END) AS dentro FROM ingressos i JOIN pedidos p ON p.id = i.pedido_id WHERE p.status = 'pago'").first();
    return json({ r: "contagem", total: c.total || 0, dentro: c.dentro || 0 });
  }
  return json({ r: "invalido", msg: "Ação desconhecida." }, 400);
}
