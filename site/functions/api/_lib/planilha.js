// Alimenta a planilha do Google "Controle financeiro AME 27" (Apps Script em site/planilha/Codigo.gs).
// Cada lançamento tem um código (V-, D-, M-): mandar de novo só atualiza a linha, nunca duplica.
// Secrets: PLANILHA_URL (endereço do app da web do Apps Script) e PLANILHA_CHAVE (a mesma chave do script).
import { extrato } from "./extrato.js";
import { registraFalha } from "./pedidos.js";

function b64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const linha = (x) => ({ id: x.id, data: x.data, tipo: x.tipo, descricao: x.descricao, categoria: x.categoria, quem: x.quem, valor: x.valor, situacao: x.situacao });

async function manda(env, itens) {
  if (!env.PLANILHA_URL || !env.PLANILHA_CHAVE || !itens.length) return { ok: false, pulou: true };
  const r = await fetch(env.PLANILHA_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ chave: env.PLANILHA_CHAVE, itens }), redirect: "follow" });
  const t = await r.text();
  let j = null;
  try { j = JSON.parse(t); } catch { /* resposta fora do esperado */ }
  if (!r.ok || !j || !j.ok) throw new Error(`Planilha ${r.status}: ${(j && j.erro) || t.slice(0, 200)}`);
  return j;
}

async function comNota(env, x) {
  const it = linha(x);
  if (x.temNota && x.mid) {
    const m = await env.DB.prepare("SELECT nota, nota_tipo, nota_nome FROM movimentos WHERE id = ?").bind(x.mid).first();
    if (m && m.nota) it.nota = { nome: m.nota_nome || "nota", tipo: m.nota_tipo || "application/octet-stream", base64: b64(new Uint8Array(m.nota)) };
  }
  return it;
}

/** Atualiza na planilha só os lançamentos com esses códigos (ex.: ["V-ABC123"]). Nunca atrapalha quem chamou. */
export async function atualizaPlanilha(env, ids) {
  if (!env.PLANILHA_URL) return;
  try {
    const L = (await extrato(env, { comApagados: true })).filter((x) => ids.includes(x.id));
    const itens = [];
    for (const x of L) itens.push(await comNota(env, x));
    await manda(env, itens);
  } catch (e) { await registraFalha(env, "planilha " + ids.join(","), e); }
}

/** Manda tudo de novo (botão do painel). As notas só sobem se a linha ainda não tiver o link. */
export async function planilhaCompleta(env) {
  if (!env.PLANILHA_URL || !env.PLANILHA_CHAVE) return "A planilha ainda não está ligada ao site (falta PLANILHA_URL).";
  const L = await extrato(env, { comApagados: true });
  const r = await manda(env, L.map(linha));
  const faltam = new Set(r.semNota || []);
  const comFoto = L.filter((x) => x.temNota && faltam.has(x.id));
  for (const x of comFoto) await manda(env, [await comNota(env, x)]);
  return `Planilha atualizada: ${L.length} lançamento(s)${comFoto.length ? `, ${comFoto.length} nota(s) fiscal(is) enviada(s) para o Drive` : ""}.`;
}
