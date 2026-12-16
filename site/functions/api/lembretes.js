// POST /api/lembretes: lembretes automáticos das camisas. Chamado todo dia de manhã pelo agendador
// (Worker "ame-lembretes" na Cloudflare), com o cabeçalho x-chave = LEMBRETE_KEY.
// Cada pessoa recebe cada lembrete uma única vez, mesmo que o agendador rode de novo.
//   19/02/2027  "Amanhã é o último dia para pedir a camisa"  -> quem tem ingresso e não pediu camisa
//   26/02/2027  "Amanhã começa a retirada das camisas"      -> quem comprou camisa
//   27/02/2027  "Hoje começa a retirada das camisas"         -> quem comprou camisa
// Para testar: { "simular": "ultimo-dia" | "retirada-amanha" | "retirada-hoje" } manda um exemplo só para a organização.
import { json, agoraISO } from "./_lib/util.js";
import { envia, moldura, p, esc, organizacao } from "./_lib/email.js";
import { registraFalha } from "./_lib/pedidos.js";

const RETIRADA = "na Barbearia Dhuiack, Rua do Cemitério, Vila de Abrantes. Se preferir, peça um Uber Flash para buscar, por sua conta";

export const MAPA = "https://maps.app.goo.gl/nXokYNkbHcNkDNw66";

export const LEMBRETES = {
  // aviso único, mandado pelo painel (sem data): nova data (06/03/2027) e local definido
  "local-definido": {
    dia: null,
    assunto: "AME 27: nova data e local confirmado",
    titulo: "Novidades do AME 27",
    corpo: (nome) => p(`Oi, ${esc(nome)}! Temos duas novidades importantes sobre o AME 27.`) +
      p("<b>1. Nova data</b><br>O AME 27 mudou de data e agora acontece no <b>sábado, 6 de março de 2027</b>, das 13h30 às 18h15. A data anterior, 20 de março, não vale mais.") +
      p("<b>2. Local confirmado</b><br>O AME 27 já tem casa: <b>Sotero Cerimonial</b><br>Rua Sotero Gomes, 468 · Vila de Abrantes, Camaçari-BA") +
      p(`<a href="${MAPA}" style="display:inline-block;background:#48281C;color:#F5F1E6;padding:12px 16px;text-decoration:none;font-size:13px;letter-spacing:1px">VER NO MAPA</a>`) +
      p("Seu ingresso continua válido para a nova data, sem você precisar fazer nada: é só apresentar o QR code do PDF na entrada, junto com um documento com foto.") +
      p("Se a nova data não der certo para você, fale com a gente no WhatsApp (71) 98638-4948.") +
      p("Nos vemos lá! 💜"),
  },
  "ultimo-dia": {
    dia: "2027-02-19",
    assunto: "Amanhã é o último dia para pedir a camisa do AME 27",
    titulo: "Último dia amanhã",
    corpo: (nome, site) => p(`Oi, ${esc(nome)}! Seu ingresso para o AME 27 está garantido.`) +
      p("Lembrete: <b>amanhã, 20 de fevereiro, é o último dia</b> para pedir a camisa do AME, rosa ou marrom. Levando uma de cada cor, o combo sai por R$ 120,00.") +
      p(`<a href="${site}/#buy" style="display:inline-block;background:#48281C;color:#F5F1E6;padding:12px 16px;text-decoration:none;font-size:13px;letter-spacing:1px">PEDIR MINHA CAMISA</a>`),
  },
  "retirada-amanha": {
    dia: "2027-02-26",
    assunto: "Amanhã começa a retirada das camisas do AME 27",
    titulo: "Retirada das camisas",
    corpo: (nome) => p(`Oi, ${esc(nome)}! Sua camisa do AME 27 está pronta.`) +
      p(`A retirada é nos dias <b>27 e 28 de fevereiro e 1º de março</b>, ${RETIRADA}.`) +
      p("Leve o e-mail da compra ou informe o nome de quem comprou."),
  },
  "retirada-hoje": {
    dia: "2027-02-27",
    assunto: "Hoje começa a retirada das camisas do AME 27",
    titulo: "A retirada começou",
    corpo: (nome) => p(`Oi, ${esc(nome)}! A partir de hoje você já pode retirar sua camisa do AME 27.`) +
      p(`A retirada vai até <b>1º de março</b>, ${RETIRADA}.`) +
      p("Leve o e-mail da compra ou informe o nome de quem comprou."),
  },
};

const hojeBahia = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

// quem recebe cada lembrete (um e-mail por pessoa, pelo e-mail de quem comprou)
async function destinatarios(env, tipo) {
  const { results } = await env.DB.prepare("SELECT comprador, n_ingressos, camisas FROM pedidos WHERE status = 'pago'").all();
  const pessoas = new Map(); // email -> { nome, ingresso, camisa }
  for (const r of results) {
    const c = JSON.parse(r.comprador), email = String(c.email || "").toLowerCase();
    if (!email) continue;
    const x = pessoas.get(email) || { nome: c.nome.split(" ")[0], ingresso: false, camisa: false };
    if (r.n_ingressos > 0) x.ingresso = true;
    if (JSON.parse(r.camisas).length) x.camisa = true;
    pessoas.set(email, x);
  }
  return [...pessoas.entries()].filter(([, x]) => (tipo === "local-definido" ? x.ingresso : tipo === "ultimo-dia" ? x.ingresso && !x.camisa : x.camisa)).map(([email, x]) => ({ email, nome: x.nome }));
}

export async function onRequestPost({ request, env }) {
  const chave = request.headers.get("x-chave") || "";
  if (!env.LEMBRETE_KEY || chave !== env.LEMBRETE_KEY) return json({ erro: "não autorizado" }, 401);
  const site = env.SITE_URL.replace(/\/$/, "");
  let b = {};
  try { b = await request.json(); } catch { /* chamada do agendador sem corpo */ }

  if (b.simular && LEMBRETES[b.simular]) {
    const L = LEMBRETES[b.simular];
    await envia(env, { para: organizacao(env), assunto: "[TESTE] " + L.assunto, html: moldura(env, L.titulo, L.corpo("Maria", site)) });
    return json({ ok: true, simulado: b.simular, para: organizacao(env).length });
  }

  const hoje = (env.MP_API && b.dia) || hojeBahia(); // "dia" só vale no ambiente de teste
  const tipo = Object.keys(LEMBRETES).find((k) => LEMBRETES[k].dia === hoje);
  if (!tipo) return json({ ok: true, hoje, nada: "nenhum lembrete hoje" });

  return json({ ok: true, hoje, ...(await dispara(env, tipo, site)) });
}

export async function quantos(env, tipo) { return (await destinatarios(env, tipo)).length; }

// manda o lembrete para quem ainda não recebeu (cada pessoa uma vez só)
export async function dispara(env, tipo, site) {
  const L = LEMBRETES[tipo];
  const lista = await destinatarios(env, tipo);
  let enviados = 0, ja = 0, falhas = 0;
  for (const d of lista) {
    const marcado = await env.DB.prepare("INSERT OR IGNORE INTO lembretes (tipo, email, enviado_em) VALUES (?, ?, ?)").bind(tipo, d.email, agoraISO()).run();
    if (!(marcado.meta && marcado.meta.changes === 1)) { ja++; continue; }
    try {
      await envia(env, { para: d.email, assunto: L.assunto, html: moldura(env, L.titulo, L.corpo(d.nome, site)) });
      enviados++;
    } catch (e) {
      falhas++;
      await env.DB.prepare("DELETE FROM lembretes WHERE tipo = ? AND email = ?").bind(tipo, d.email).run(); // tenta de novo na próxima rodada
      await registraFalha(env, "lembrete " + tipo, e);
    }
  }
  return { tipo, enviados, ja, falhas };
}
