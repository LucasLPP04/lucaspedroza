// Envio dos e-mails pelo Resend (resend.com).
import { brl } from "./util.js";

function b64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function moldura(env, titulo, corpoHtml) {
  const site = env.SITE_URL.replace(/\/$/, "");
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#F5F1E6;font-family:Helvetica,Arial,sans-serif;color:#48281C">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F1E6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FBF8F2">
<tr><td align="center" style="background:#48281C;padding:34px 24px 26px"><img src="${site}/img/logo-creme.png" width="150" alt="ame" style="display:block;width:150px;height:auto"><div style="color:#F3C9D5;font-size:10px;letter-spacing:3px;margin-top:14px">A MAIS EXCELENTE · 20.03.2027</div></td></tr>
<tr><td style="height:4px;background:#F3C9D5;line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:28px 26px 8px"><h1 style="margin:0 0 14px;font-family:Georgia,serif;font-weight:400;font-size:26px;line-height:1.2">${titulo}</h1>${corpoHtml}</td></tr>
<tr><td style="padding:18px 26px 30px;font-size:12px;line-height:1.6;color:#7a5a4e">Teatro Tupinambá · Av. Tiradentes, 960, Vila de Abrantes, Camaçari - BA<br>Dúvidas: fale com a gente no WhatsApp <a href="https://wa.me/5571986384948" style="color:#48281C">(71) 98638-4948</a> ou no Instagram <a href="https://instagram.com/amexcelente" style="color:#48281C">@amexcelente</a>.</td></tr>
</table></td></tr></table></body></html>`;
}

const p = (t) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6">${t}</p>`;

async function envia(env, { para, assunto, html, anexos }) {
  const r = await fetch((env.RESEND_API || "https://api.resend.com") + "/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [para],
      reply_to: env.EMAIL_REPLY,
      subject: assunto,
      html,
      attachments: (anexos || []).map((a) => ({ filename: a.nome, content: b64(a.bytes) })),
    }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

/**
 * Manda os e-mails de um pedido pago.
 * - Quem comprou recebe o resumo do pedido e todos os ingressos.
 * - Cada pessoa com ingresso (com e-mail diferente de quem comprou) recebe o próprio ingresso.
 * @param pdfs Map codigo -> bytes do PDF daquele ingresso; todos = bytes do PDF com todos
 */
export async function emailsDoPedido(env, pedido, ingressos, pdfs, todos) {
  const c = pedido.comprador;
  const camisas = pedido.camisas;
  const COR = { rosa: "rosa", marrom: "marrom" };
  const entrega = pedido.entrega === "uber" ? "Uber Flash, pedido e pago por você" : "retirada na Barbearia Dhuiack (Rua do Cemitério, Vila de Abrantes)";

  let resumo = "";
  if (ingressos.length) resumo += p(`<b>Ingressos (${ingressos.length}):</b><br>${ingressos.map((i) => esc(i.nome)).join("<br>")}`);
  if (camisas.length) {
    const grupos = {};
    for (const x of camisas) { const k = `Camisa ${COR[x.cor]} · ${x.tam}`; grupos[k] = (grupos[k] || 0) + 1; }
    resumo += p(`<b>Camisas (${camisas.length}):</b><br>${Object.entries(grupos).map(([k, q]) => `${q}× ${k}`).join("<br>")}<br>Entrega: ${entrega}. Avisamos por WhatsApp quando estiverem prontas.`);
  }
  resumo += p(`<b>Total pago:</b> ${brl(pedido.total)} · Pedido ${pedido.id}`);

  const primeiro = esc(c.nome.split(" ")[0]);
  const intro = ingressos.length
    ? `Oi, ${primeiro}! Seu pagamento foi aprovado. ${ingressos.length > 1 ? "Os ingressos estão" : "O ingresso está"} em anexo, em PDF. Na entrada, é só mostrar o QR code no celular, com um documento com foto.`
    : `Oi, ${primeiro}! Seu pagamento foi aprovado e o seu pedido de camisa está confirmado.`;

  const enviados = [];
  await envia(env, {
    para: c.email,
    assunto: ingressos.length ? "Seus ingressos do AME 27" : "Seu pedido do AME 27",
    html: moldura(env, "Pedido confirmado", p(intro) + resumo),
    anexos: ingressos.length ? [{ nome: ingressos.length > 1 ? "ingressos-ame27.pdf" : "ingresso-ame27.pdf", bytes: todos }] : [],
  });
  enviados.push(c.email);

  for (const i of ingressos) {
    if (i.email === c.email) continue;
    await envia(env, {
      para: i.email,
      assunto: "Seu ingresso do AME 27",
      html: moldura(env, "Seu ingresso chegou", p(`Oi, ${esc(i.nome.split(" ")[0])}! ${esc(c.nome)} garantiu o seu lugar no AME 27. O ingresso está em anexo, em PDF.`) + p("Na entrada, é só mostrar o QR code no celular, com um documento com foto. Ele vale uma entrada, então não compartilhe o arquivo.")),
      anexos: [{ nome: "ingresso-ame27.pdf", bytes: pdfs.get(i.codigo) }],
    });
    enviados.push(i.email);
  }
  return enviados;
}
