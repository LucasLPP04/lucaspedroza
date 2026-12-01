// POST /api/patrocinio: ficha de interesse de patrocínio (página /patrocinio).
// Guarda no banco, avisa a organização por e-mail e confirma o recebimento para quem enviou.
import { json, novoId, agoraISO, assinatura } from "./_lib/util.js";
import { soDigitos } from "./_lib/regras.js";
import { avisaOrganizacao, envia, moldura, p, esc } from "./_lib/email.js";
import { registraFalha } from "./_lib/pedidos.js";

export const RAMOS = ["Moda / roupas", "Beleza / salão / estética", "Maquiagem", "Livraria / artigos cristãos", "Confeitaria / café / alimentação", "Flores / decoração", "Saúde (ótica, farmácia, clínica)", "Outro"];
export const COTAS = {
  bronze: "Bronze · R$ 199: logo no telão, logo no site e agradecimento nos stories",
  prata: "Prata · R$ 399: tudo do Bronze + story da marca, kit das congressistas, sorteio no palco e destaque no site",
  excelente: "A Mais Excelente · R$ 799: tudo do Prata + mesa ou estande, momento no palco, post colaborativo e exclusividade do ramo",
  personalizado: "Personalizada: proposta própria (produtos, serviços ou valor acima de R$ 800)",
  conversar: "Ainda não sei: quero conversar primeiro",
  // nomes antigos, para fichas enviadas antes da mudança
  ouro: "Ouro (cota antiga)", permuta: "Permuta (cota antiga)",
};
const CONTATOS = ["WhatsApp", "Instagram", "E-mail", "Ligação"];
const HORARIOS = ["Manhã", "Tarde", "Noite"];

const txt = (v, n = 200) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, n);
const longo = (v, n = 1500) => String(v == null ? "" : v).trim().slice(0, n);
const lista = (v, ok) => (Array.isArray(v) ? v.filter((x) => ok.includes(x)) : []);

export async function onRequestPost({ request, env }) {
  try {
    if (Number(request.headers.get("content-length") || 0) > 20000) return json({ erro: "Ficha grande demais." }, 413);
    let b;
    try { b = await request.json(); } catch { return json({ erro: "Ficha inválida." }, 400); }

    const f = {
      empresa: txt(b.empresa, 120), responsavel: txt(b.responsavel, 120), whatsapp: soDigitos(b.whatsapp).slice(0, 13),
      instagram: txt(b.instagram, 60).replace(/^@+/, ""), email: txt(b.email, 160).toLowerCase(), cidade: txt(b.cidade, 80),
      ramos: lista(b.ramos, RAMOS), ramoOutro: txt(b.ramoOutro, 80), vende: longo(b.vende, 1200),
      cota: COTAS[b.cota] ? b.cota : "", permuta: longo(b.permuta, 800),
      contatos: lista(b.contatos, CONTATOS), horarios: lista(b.horarios, HORARIOS), mensagem: longo(b.mensagem, 1500),
    };
    if (f.empresa.length < 2) return json({ erro: "Informe o nome da empresa." }, 400);
    if (f.responsavel.split(" ").filter((w) => w.length > 1).length < 2) return json({ erro: "Informe o nome completo de quem é responsável." }, 400);
    if (f.whatsapp.length < 10) return json({ erro: "Informe o WhatsApp com DDD." }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) return json({ erro: "Confira o e-mail." }, 400);
    if (f.cidade.length < 2) return json({ erro: "Informe a cidade." }, 400);
    if (!f.cota) return json({ erro: "Escolha como quer participar." }, 400);
    if (!b.aceite) return json({ erro: "Para enviar, autorize o contato do AME." }, 400);

    // no máximo 5 fichas a cada 10 minutos vindas do mesmo lugar
    const origem = await assinatura(env.TICKET_SECRET, "ip:" + (request.headers.get("cf-connecting-ip") || "local"));
    const desde = new Date(Date.now() - 10 * 60000).toISOString();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM patrocinios WHERE origem = ? AND criado_em > ?").bind(origem, desde).first();
    if (n && n.n >= 5) return json({ erro: "Muitas fichas seguidas. Espere alguns minutos e tente de novo." }, 429);

    const id = "P" + novoId(7);
    await env.DB.prepare("INSERT INTO patrocinios (id, criado_em, dados, origem) VALUES (?, ?, ?, ?)").bind(id, agoraISO(), JSON.stringify(f), origem).run();

    // e-mails (se falharem, a ficha já está salva e aparece no painel)
    try {
      await avisaOrganizacao(env, { assunto: `Nova ficha de patrocínio: ${f.empresa}`, titulo: "Nova ficha de patrocínio", corpo: resumoHtml(env, f, id), responderPara: f.email });
    } catch (e) { await registraFalha(env, "aviso de patrocínio " + id, e); }
    try {
      await envia(env, {
        para: f.email, assunto: "Recebemos sua ficha de patrocínio · AME 27",
        html: moldura(env, "Ficha recebida", p(`Oi, ${esc(f.responsavel.split(" ")[0])}! Que alegria ter ${esc(f.empresa)} com a gente.`) + p("Recebemos sua ficha de interesse de patrocínio e vamos entrar em contato para conversar sobre a parceria.") + p("Agradecemos por acreditar no AME! Juntos, vamos levantar outras mulheres.")),
      });
    } catch (e) { await registraFalha(env, "confirmação de patrocínio " + id, e); }

    return json({ ok: true, id });
  } catch (e) {
    await registraFalha(env, "patrocínio", e);
    return json({ erro: "Não deu para enviar agora. Tente de novo em instantes." }, 502);
  }
}

export function resumoHtml(env, f, id) {
  const site = env.SITE_URL.replace(/\/$/, "");
  const linha = (k, v) => (v ? `<tr><td style="padding:6px 10px 6px 0;vertical-align:top;color:#7a5a4e;font-size:13px;white-space:nowrap">${k}</td><td style="padding:6px 0;font-size:14px">${v}</td></tr>` : "");
  const tel = f.whatsapp;
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin-bottom:14px">` +
    linha("Empresa", `<b>${esc(f.empresa)}</b>`) + linha("Responsável", esc(f.responsavel)) +
    linha("WhatsApp", `<a href="https://wa.me/55${tel}" style="color:#48281C">${esc(tel)}</a>`) +
    linha("Instagram", f.instagram ? `<a href="https://instagram.com/${encodeURIComponent(f.instagram)}" style="color:#48281C">@${esc(f.instagram)}</a>` : "") +
    linha("E-mail", esc(f.email)) + linha("Cidade", esc(f.cidade)) +
    linha("Ramo", esc([...f.ramos.filter((r) => r !== "Outro"), f.ramos.includes("Outro") ? "Outro: " + (f.ramoOutro || "—") : ""].filter(Boolean).join(", "))) +
    linha("O que vende", esc(f.vende)) + linha("Participação", `<b>${esc(COTAS[f.cota])}</b>`) + linha("Proposta", esc(f.permuta)) +
    linha("Falar por", esc(f.contatos.join(", "))) + linha("Horário", esc(f.horarios.join(", "))) + linha("Mensagem", esc(f.mensagem)) +
    `</table>` + p(`Responda este e-mail para falar direto com ${esc(f.responsavel.split(" ")[0])}. Ficha ${esc(id)} · <a href="${site}/painel" style="color:#48281C">abrir o painel</a>`);
}
