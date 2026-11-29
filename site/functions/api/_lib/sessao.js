// Entrada com senha no painel (ADMIN_KEY) e na portaria (PORTARIA_KEY).
// A senha é digitada num formulário (aceita qualquer caractere) e vira um cookie assinado,
// que deixa de valer sozinho se a senha for trocada no painel da Cloudflare.
import { assinatura } from "./util.js";

const senhaDe = (env, tipo) => String((tipo === "port" ? env.PORTARIA_KEY || env.ADMIN_KEY : env.ADMIN_KEY) || "").trim();

async function marca(env, tipo) {
  const s = senhaDe(env, tipo);
  if (s.length < 8) return null;
  return assinatura(env.TICKET_SECRET, `sessao:${tipo}:${s}`);
}

function cookie(request, nome) {
  const c = request.headers.get("cookie") || "";
  const m = c.match(new RegExp("(?:^|;\\s*)" + nome + "=([^;]+)"));
  return m ? m[1] : "";
}

export async function logado(request, env, tipo) {
  const m = await marca(env, tipo);
  return !!m && cookie(request, "ame_" + tipo) === m;
}

export function senhaCerta(env, tipo, senha) {
  const s = senhaDe(env, tipo);
  return s.length >= 8 && String(senha || "").trim() === s;
}

export async function entra(env, tipo, destino) {
  const m = await marca(env, tipo);
  return new Response(null, { status: 303, headers: { Location: destino, "Set-Cookie": `ame_${tipo}=${m}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict`, "Cache-Control": "no-store" } });
}

export function sai(tipo, destino) {
  return new Response(null, { status: 303, headers: { Location: destino, "Set-Cookie": `ame_${tipo}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`, "Cache-Control": "no-store" } });
}

export const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const ESTILO = `:root{--choc:#48281C;--beach:#F5F1E6;--paper:#FBF8F2;--pink:#F3C9D5;--line:rgba(72,40,28,.15)}
*{box-sizing:border-box}body{margin:0;background:var(--beach);color:var(--choc);font:15px/1.5 Helvetica,Arial,sans-serif}
h1{font:400 34px/1.1 Georgia,serif;margin:6px 0 4px}.k{font-size:11px;letter-spacing:.24em;text-transform:uppercase;opacity:.7}
input,button{font:inherit}button,.bt{border:0;background:var(--choc);color:var(--beach);padding:14px 16px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;text-decoration:none;display:inline-block}
input[type=text],input[type=password],input[type=email],input[type=search]{width:100%;height:48px;padding:0 14px;border:1px solid rgba(72,40,28,.3);background:var(--paper);color:var(--choc);font-size:16px;border-radius:0;-webkit-appearance:none}
.login{max-width:380px;margin:12vh auto 0;padding:0 20px}.login form{display:flex;flex-direction:column;gap:12px;margin-top:22px}
.erro{background:var(--pink);padding:10px 12px;font-size:14px}`;

export function telaSenha({ titulo, acao, erro }) {
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(titulo)} · AME 27</title><style>${ESTILO}</style></head><body>
<div class="login"><span class="k">AME 27</span><h1>${esc(titulo)}</h1>
<form method="post" action="${esc(acao)}"><input type="hidden" name="acao" value="entrar">
${erro ? '<p class="erro">Senha incorreta. Confira e tente de novo.</p>' : ""}
<input type="password" name="chave" placeholder="Senha" autocomplete="current-password" autofocus required>
<button type="submit">Entrar</button></form></div></body></html>`, { status: erro ? 401 : 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

export async function lerFormulario(request) {
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) return await request.formData();
  return new FormData();
}
