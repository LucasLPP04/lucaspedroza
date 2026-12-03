// GET /api/cupom?c=CODIGO  confere um cupom de desconto (os códigos ficam só no banco, tabela cupons)
import { json } from "./_lib/util.js";

export async function achaCupom(env, codigo) {
  const c = String(codigo || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
  if (!c) return null;
  try {
    const r = await env.DB.prepare("SELECT codigo, percentual, ingressos FROM cupons WHERE codigo = ? AND ativo = 1").bind(c).first();
    return r ? { codigo: r.codigo, percentual: Number(r.percentual), ingressos: Number(r.ingressos) } : null;
  } catch { return null; } // tabela ainda não criada
}

export async function onRequestGet({ request, env }) {
  const c = await achaCupom(env, new URL(request.url).searchParams.get("c"));
  if (!c) return json({ ok: false, erro: "Cupom inválido." }, 404);
  return json({ ok: true, codigo: c.codigo, percentual: c.percentual, ingressos: c.ingressos });
}
