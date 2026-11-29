const ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // sem 0/O, 1/I/L

export function novoId(n = 10) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (const x of b) s += ALFABETO[x % ALFABETO.length];
  return s;
}

export async function assinatura(segredo, texto) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto)));
  let s = "";
  for (let i = 0; i < 8; i++) s += sig[i].toString(16).padStart(2, "0");
  return s.toUpperCase();
}

// Conteúdo do QR code de cada ingresso: AME27.<código>.<assinatura>
export async function conteudoQR(env, codigo) {
  return `AME27.${codigo}.${await assinatura(env.TICKET_SECRET, codigo)}`;
}

export function json(dados, status = 200) {
  return new Response(JSON.stringify(dados), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

export const brl = (v) => "R$ " + Number(v).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export function agoraISO() {
  return new Date().toISOString();
}
