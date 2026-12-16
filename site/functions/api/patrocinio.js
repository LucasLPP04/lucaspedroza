// /api/patrocinio (página /patrocinio)
//   POST { ...ficha }                      ficha de interesse: guarda, avisa a organização e confirma para a empresa
//   POST { ...ficha, pagar: true, ... }    pagamento da cota pelo site: guarda, aceita o termo e devolve o link do Mercado Pago
//   GET  ?id=PXXXXXXX                      situação do pagamento (a página consulta quando a empresa volta do Mercado Pago)
import { json, novoId, agoraISO, assinatura, brl } from "./_lib/util.js";
import { soDigitos, cpfValido } from "./_lib/regras.js";
import { avisaOrganizacao, envia, moldura, p, esc } from "./_lib/email.js";
import { registraFalha, valores } from "./_lib/pedidos.js";
import { criaPreferenciaPatrocinio, pagamentosDoPedido, nomeContaAtual } from "./_lib/mercadopago.js";
import { atualizaPlanilha } from "./_lib/planilha.js";

export const RAMOS = ["Moda / roupas", "Beleza / salão / estética", "Maquiagem", "Livraria / artigos cristãos", "Confeitaria / café / alimentação", "Flores / decoração", "Saúde (ótica, farmácia, clínica)", "Outro"];
export const COTAS = {
  bronze: "Bronze · R$ 100: logo no site, agradecimento durante o evento e nos stories",
  prata: "Prata · R$ 200: tudo da Bronze + story da marca, kit das congressistas, sorteio no palco e card de destaque no site",
  excelente: "A Mais Excelente · R$ 300: tudo da Prata + mesa ou estande, post colaborativo e exclusividade de nicho",
  personalizado: "Empresarial: proposta da empresa, a partir de R$ 200 (dinheiro, produtos ou serviços), com benefícios combinados",
  conversar: "Ainda não sei: quero conversar primeiro",
  // nomes antigos, para fichas enviadas antes da mudança
  ouro: "Ouro (cota antiga)", permuta: "Permuta (cota antiga)",
};
// cotas que podem ser pagas pelo site, à vista
export const PRECOS = { bronze: 100, prata: 200, excelente: 300 };
export const NOME_COTA = { bronze: "Bronze", prata: "Prata", excelente: "A Mais Excelente" };
export const BENEFICIOS = {
  bronze: ["Logo no site, na seção de patrocinadoras", "Agradecimento à marca durante o evento", "Agradecimento nos stories do Instagram @amexcelente"],
  prata: ["Story individual apresentando a marca (produtos para o vídeo fornecidos pela marca)", "Participação no kit das congressistas: cupons, cartões ou brindes (fornecidos pela marca)", "Sorteio de um produto no palco, com o nome da marca", "Card de destaque no site, na seção de patrocinadoras, com link para a loja ou Instagram"],
  excelente: ["Mesa ou estande no espaço do evento (vagas limitadas)", "Post colaborativo no feed do @amexcelente", "Exclusividade de nicho: única marca do seu ramo nesta cota"],
};
export const TERMO_VERSAO = "4 · 16/12/2026"; // v4: nova data (06/03/2027) e prazos antecipados; // v2: local definido (Sotero Cerimonial); v3: novas cotas (R$ 100/200/300 e Empresarial)
const WHATS = "5571986384948";
const CONTATOS = ["WhatsApp", "Instagram", "E-mail", "Ligação"];
const HORARIOS = ["Manhã", "Tarde", "Noite"];
const LOGO_MAX = 2000000;

const txt = (v, n = 200) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, n);
const longo = (v, n = 1500) => String(v == null ? "" : v).trim().slice(0, n);
const lista = (v, ok) => (Array.isArray(v) ? v.filter((x) => ok.includes(x)) : []);

export function cnpjValido(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (base) => { let s = 0, w = base.length - 7; for (const d of base) { s += +d * w--; if (w < 2) w = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return dv(c.slice(0, 12)) === +c[12] && dv(c.slice(0, 13)) === +c[13];
}
// todos os benefícios de uma cota (cada cota soma os da anterior)
export function beneficiosDe(cota) {
  const ordem = ["bronze", "prata", "excelente"], i = ordem.indexOf(cota);
  return i < 0 ? [] : ordem.slice(0, i + 1).flatMap((k) => BENEFICIOS[k]);
}
export const linkWhats = (texto) => `https://wa.me/${WHATS}?text=${encodeURIComponent(texto)}`;

function lerFicha(b) {
  const f = {
    empresa: txt(b.empresa, 120), responsavel: txt(b.responsavel, 120), whatsapp: soDigitos(b.whatsapp).slice(0, 13),
    instagram: txt(b.instagram, 60).replace(/^@+/, ""), email: txt(b.email, 160).toLowerCase(), cidade: txt(b.cidade, 80),
    ramos: lista(b.ramos, RAMOS), ramoOutro: txt(b.ramoOutro, 80), vende: longo(b.vende, 1200),
    cota: COTAS[b.cota] ? b.cota : "", permuta: longo(b.permuta, 800),
    contatos: lista(b.contatos, CONTATOS), horarios: lista(b.horarios, HORARIOS), mensagem: longo(b.mensagem, 1500),
  };
  if (f.empresa.length < 2) return { erro: "Informe o nome da empresa." };
  if (f.responsavel.split(" ").filter((w) => w.length > 1).length < 2) return { erro: "Informe o nome completo de quem é responsável." };
  if (f.whatsapp.length < 10) return { erro: "Informe o WhatsApp com DDD." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) return { erro: "Confira o e-mail." };
  if (f.cidade.length < 2) return { erro: "Informe a cidade." };
  if (!f.cota) return { erro: "Escolha como quer participar." };
  if (!b.aceite) return { erro: "Para enviar, autorize o contato do AME." };
  return { f };
}

export async function onRequestPost({ request, env }) {
  try {
    const tam = Number(request.headers.get("content-length") || 0);
    if (tam > 3200000) return json({ erro: "Os arquivos são grandes demais. Envie a logo com até 2 MB." }, 413);
    let b;
    try { b = await request.json(); } catch { return json({ erro: "Ficha inválida." }, 400); }
    if (!b.pagar && tam > 20000) return json({ erro: "Ficha grande demais." }, 413);
    const { f, erro } = lerFicha(b);
    if (erro) return json({ erro }, 400);

    // no máximo 5 fichas a cada 10 minutos vindas do mesmo lugar
    const origem = await assinatura(env.TICKET_SECRET, "ip:" + (request.headers.get("cf-connecting-ip") || "local"));
    const desde = new Date(Date.now() - 10 * 60000).toISOString();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM patrocinios WHERE origem = ? AND criado_em > ?").bind(origem, desde).first();
    if (n && n.n >= 5) return json({ erro: "Muitas fichas seguidas. Espere alguns minutos e tente de novo." }, 429);

    if (b.pagar) return await pagar(env, b, f, origem);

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

// ---------- pagamento da cota pelo site
async function pagar(env, b, f, origem) {
  if (!env.MP_ACCESS_TOKEN) return json({ erro: "O pagamento pelo site abre em breve. Envie só a ficha e a gente entra em contato." }, 503);
  const valor = PRECOS[f.cota];
  if (!valor) return json({ erro: "Essa opção é combinada por contato. Envie só a ficha." }, 400);
  const documento = soDigitos(b.documento);
  if (!(documento.length === 11 ? cpfValido(documento) : cnpjValido(documento))) return json({ erro: "Confira o CNPJ ou CPF da empresa." }, 400);
  if (b.termo !== true) return json({ erro: "Para pagar, leia e aceite o termo de patrocínio." }, 400);
  let site = txt(b.site, 200);
  if (site && !/^https?:\/\//i.test(site)) site = "https://" + site;
  if (site && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(site)) return json({ erro: "Confira o endereço do site ou da loja." }, 400);
  f.documento = documento;
  f.divulgacao = txt(b.divulgacao, 120) || f.empresa;
  f.site = site;

  if (f.cota === "excelente") {
    const { results } = await env.DB.prepare("SELECT dados FROM patrocinios WHERE cota = 'excelente' AND situacao = 'pago'").all();
    const vagas = Number(env.EXCELENTE_VAGAS || 0);
    if (vagas && results.length >= vagas) return json({ erro: "As vagas da cota A Mais Excelente acabaram. Fale com a gente no WhatsApp para ver outra forma de participar.", whatsapp: true }, 409);
    // exclusividade: a primeira empresa de cada ramo que paga a cota garante o ramo
    const ocupados = new Set(results.flatMap((r) => (JSON.parse(r.dados).ramos || []).filter((x) => x !== "Outro")));
    const conflito = f.ramos.filter((x) => x !== "Outro" && ocupados.has(x));
    if (conflito.length) return json({ erro: `A cota A Mais Excelente já tem uma patrocinadora do ramo ${conflito.join(", ")}. Fale com a gente no WhatsApp para ver outra forma de participar.`, whatsapp: true }, 409);
  }

  let logo = null, logoTipo = null;
  if (b.logo && b.logo.base64) {
    logoTipo = String(b.logo.tipo || "");
    if (!/^(image\/(png|jpeg|webp|svg\+xml)|application\/pdf)$/.test(logoTipo)) return json({ erro: "A logo precisa ser PNG, JPG, SVG ou PDF." }, 400);
    try { logo = Uint8Array.from(atob(String(b.logo.base64)), (c) => c.charCodeAt(0)); } catch { return json({ erro: "Não deu para ler o arquivo da logo." }, 400); }
    if (logo.length > LOGO_MAX) return json({ erro: "A logo tem mais de 2 MB. Envie um arquivo menor." }, 400);
  }

  const id = "P" + novoId(7), agora = agoraISO();
  const aceite = { nome: f.responsavel, documento, empresa: f.empresa, quando: agora, versao: TERMO_VERSAO, origem };
  await env.DB.prepare("INSERT INTO patrocinios (id, criado_em, dados, origem, situacao, cota, valor, aceite, conta, logo, logo_tipo) VALUES (?, ?, ?, ?, 'aguardando', ?, ?, ?, ?, ?, ?)")
    .bind(id, agora, JSON.stringify(f), origem, f.cota, valor, JSON.stringify(aceite), nomeContaAtual(env), logo, logoTipo).run();
  try {
    const pref = await criaPreferenciaPatrocinio(env, { id, titulo: `Patrocínio AME 27 · Cota ${NOME_COTA[f.cota]}`, valor, empresa: f.empresa, email: f.email, documento, responsavel: f.responsavel });
    await env.DB.prepare("UPDATE patrocinios SET mp_preferencia = ? WHERE id = ?").bind(pref.id, id).run();
    return json({ ok: true, id, url: pref.url });
  } catch (e) {
    await registraFalha(env, "pagamento de patrocínio " + id, e);
    return json({ erro: "Não deu para abrir o pagamento agora. Tente de novo em instantes ou fale com a gente no WhatsApp.", whatsapp: true }, 502);
  }
}

const SITUACAO = { approved: "pago", authorized: "aguardando", pending: "aguardando", in_process: "aguardando", in_mediation: "pago", rejected: "recusado", cancelled: "cancelado", refunded: "devolvido", charged_back: "devolvido" };

/** Aplica o que o Mercado Pago diz de um pagamento de cota. Envia recibo e avisos uma única vez. */
export async function aplicaPatrocinio(env, pg) {
  const id = String(pg.external_reference || "").replace(/^PAT-/, "");
  const r = await env.DB.prepare("SELECT * FROM patrocinios WHERE id = ?").bind(id).first();
  if (!r) return null;
  let nova = SITUACAO[pg.status] || "aguardando";
  if (nova === "pago" && Number(pg.transaction_amount) + 0.001 < Number(r.valor)) nova = "aguardando";
  if (nova === "pago") {
    const v = valores(pg);
    const up = await env.DB.prepare("UPDATE patrocinios SET situacao = 'pago', mp_pagamento = ?, forma_pagamento = ?, pago_em = ?, valor_liquido = ?, libera_em = ?, conta = ? WHERE id = ? AND (situacao IS NULL OR situacao != 'pago')")
      .bind(String(pg.id), pg.payment_type_id || null, agoraISO(), v.liquido, pg.money_release_date ? new Date(pg.money_release_date).toISOString() : null, pg._conta || r.conta || nomeContaAtual(env), id).run();
    if (up.meta && up.meta.changes === 1) {
      const atual = await env.DB.prepare("SELECT * FROM patrocinios WHERE id = ?").bind(id).first();
      await emailsPatrocinio(env, atual);
      await atualizaPlanilha(env, ["P-" + id]);
    }
    return "pago";
  }
  if (r.situacao === "pago" && (nova === "devolvido" || nova === "cancelado")) {
    await env.DB.prepare("UPDATE patrocinios SET situacao = 'devolvido' WHERE id = ?").bind(id).run();
    await atualizaPlanilha(env, ["P-" + id]);
    return "devolvido";
  }
  if (r.situacao !== "pago") await env.DB.prepare("UPDATE patrocinios SET situacao = ?, mp_pagamento = ? WHERE id = ?").bind(nova, String(pg.id), id).run();
  return r.situacao === "pago" ? "pago" : nova;
}

const FORMA = { bank_transfer: "Pix", credit_card: "Cartão de crédito (à vista)", debit_card: "Cartão de débito", ticket: "Boleto", account_money: "Saldo Mercado Pago" };
const dataHora = (iso) => { const d = new Date(new Date(iso).getTime() - 3 * 3600000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} às ${d.slice(11, 16)}`; };
const docFmt = (d) => (d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4"));

async function emailsPatrocinio(env, r) {
  const f = JSON.parse(r.dados), a = JSON.parse(r.aceite || "{}"), site = env.SITE_URL.replace(/\/$/, "");
  const nomeCota = NOME_COTA[r.cota] || r.cota;
  const linha = (k, v) => `<tr><td style="padding:6px 12px 6px 0;color:#7a5a4e;font-size:13px;white-space:nowrap;vertical-align:top">${k}</td><td style="padding:6px 0;font-size:14px">${v}</td></tr>`;
  const recibo = `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:4px 0 16px;border-top:1px solid #eadfd6;border-bottom:1px solid #eadfd6">` +
    linha("Patrocinadora", `<b>${esc(f.empresa)}</b><br>${esc(docFmt(f.documento || ""))}`) + linha("Cota", `<b>${esc(nomeCota)}</b>`) +
    linha("Valor pago", `<b>${brl(r.valor)}</b>, à vista`) + linha("Forma", esc(FORMA[r.forma_pagamento] || r.forma_pagamento || "Mercado Pago")) +
    linha("Data", esc(dataHora(r.pago_em))) + linha("Recebido por", "AME · A Mais Excelente (conta de Lucas Pedroza, responsável financeiro)") + linha("Código", esc(r.id)) + `</table>`;
  const lista = `<ul style="margin:0 0 14px;padding-left:20px;font-size:14px;line-height:1.6">${beneficiosDe(r.cota).map((x) => `<li>${esc(x)}</li>`).join("")}<li>Relatório com fotos em até 15 dias depois do evento</li></ul>`;
  const prazos = [
    r.logo ? "Recebemos a sua logo. Se quiser trocar, é só responder este e-mail." : "<b>Envie a logo</b> (PNG com fundo transparente ou arquivo vetorial) respondendo este e-mail, até 15/02/2027.",
    r.cota !== "bronze" ? "<b>Itens do kit e produto do sorteio:</b> entrega em até 10 dias depois do pagamento, e no máximo até 24/02/2027. A organização informa a quantidade de kits." : "",
  ].filter(Boolean).map((x) => p(x)).join("");
  const zap = linkWhats(`Olá! Sou da ${f.empresa} e acabei de garantir a cota A Mais Excelente do AME 27 (código ${r.id}). Quero combinar a mesa ou estande.`);
  const botaoZap = r.cota === "excelente" ? p(`<a href="${zap}" style="display:inline-block;background:#48281C;color:#F5F1E6;text-decoration:none;padding:14px 18px;font-size:13px;letter-spacing:1.5px">FALAR COM A ORGANIZAÇÃO NO WHATSAPP</a>`) + p("Como a cota A Mais Excelente tem mesa ou estande, fale com a gente para combinar o espaço.") : "";
  const termo = p(`<small style="color:#7a5a4e">Termo de patrocínio (versão ${esc(a.versao || TERMO_VERSAO)}) aceito eletronicamente por ${esc(a.nome || f.responsavel)}, em nome de ${esc(f.empresa)} (${esc(docFmt(f.documento || ""))}), em ${esc(dataHora(a.quando || r.criado_em))}. Leia o termo em <a href="${site}/patrocinio/termo/" style="color:#48281C">${site.replace(/^https?:\/\//, "")}/patrocinio/termo</a>. Este e-mail vale como recibo.</small>`);
  try {
    await envia(env, {
      para: f.email, assunto: `Patrocínio confirmado · Cota ${nomeCota} · AME 27`,
      html: moldura(env, "Patrocínio confirmado", p(`Oi, ${esc(f.responsavel.split(" ")[0])}! O pagamento foi aprovado e ${esc(f.empresa)} agora faz parte do AME 27. Que alegria ter vocês com a gente!`) + recibo +
        p("<b>O que a sua marca recebe:</b>") + lista + p("<b>Próximos passos:</b>") + prazos + botaoZap + termo),
    });
  } catch (e) { await registraFalha(env, "recibo de patrocínio " + r.id, e); }
  // duas empresas do mesmo ramo pagando a A Mais Excelente quase ao mesmo tempo: avisa a organização
  let conflito = "";
  if (r.cota === "excelente") {
    try {
      const { results } = await env.DB.prepare("SELECT dados FROM patrocinios WHERE cota = 'excelente' AND situacao = 'pago' AND id != ?").bind(r.id).all();
      const meus = (f.ramos || []).filter((x) => x !== "Outro");
      const outros = results.map((x) => JSON.parse(x.dados)).filter((d) => (d.ramos || []).some((x) => meus.includes(x)));
      if (outros.length) conflito = p(`<b style="color:#C5221F">Atenção:</b> já existe outra patrocinadora A Mais Excelente do mesmo ramo (${esc(outros.map((d) => d.empresa).join(", "))}). As duas pagaram quase ao mesmo tempo. Combinem com as empresas como resolver.`);
    } catch { /* segue */ }
  }
  try {
    await avisaOrganizacao(env, {
      assunto: `Patrocínio pago: ${f.empresa} · ${nomeCota} · ${brl(r.valor)}`, titulo: "Patrocínio pago pelo site",
      corpo: p(`<b>${brl(r.valor)}</b> · cota ${esc(nomeCota)} · líquido ${r.valor_liquido != null ? brl(r.valor_liquido) : "—"}`) + resumoHtml(env, f, r.id) +
        p(`Documento: ${esc(docFmt(f.documento || ""))}${f.site ? ` · site: <a href="${esc(f.site)}" style="color:#48281C">${esc(f.site)}</a>` : ""} · nome na divulgação: ${esc(f.divulgacao || f.empresa)}`) +
        p(r.logo ? "A logo está em anexo." : "<b>A logo ainda não foi enviada.</b> A empresa foi orientada a responder o e-mail com ela.") +
        (r.cota === "excelente" ? p("Cota A Mais Excelente: a empresa recebeu o botão para falar no WhatsApp e combinar a mesa ou estande.") + conflito : ""),
      responderPara: f.email,
      anexos: r.logo ? [{ nome: `logo-${f.empresa.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${{ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg", "application/pdf": "pdf" }[r.logo_tipo] || "bin"}`, bytes: new Uint8Array(r.logo) }] : [],
    });
  } catch (e) { await registraFalha(env, "aviso de patrocínio pago " + r.id, e); }
}

// a página consulta a situação quando a empresa volta do Mercado Pago
export async function onRequestGet({ request, env }) {
  const id = String(new URL(request.url).searchParams.get("id") || "").toUpperCase();
  if (!/^P[A-Z0-9]{7}$/.test(id)) return json({ erro: "Código inválido." }, 400);
  let r = await env.DB.prepare("SELECT id, situacao, cota, valor, dados, conta FROM patrocinios WHERE id = ?").bind(id).first();
  if (!r || !r.cota) return json({ erro: "Não encontrado." }, 404);
  if (r.situacao !== "pago" && env.MP_ACCESS_TOKEN) {
    try {
      const l = await pagamentosDoPedido(env, "PAT-" + id, r.conta);
      const pg = l.find((x) => x.status === "approved") || l[0];
      if (pg) await aplicaPatrocinio(env, pg);
      r = await env.DB.prepare("SELECT id, situacao, cota, valor, dados FROM patrocinios WHERE id = ?").bind(id).first();
    } catch (e) { await registraFalha(env, "consulta de patrocínio " + id, e); }
  }
  const f = JSON.parse(r.dados);
  return json({
    situacao: r.situacao, cota: r.cota, nomeCota: NOME_COTA[r.cota], valor: r.valor, empresa: f.empresa,
    whatsapp: r.cota === "excelente" && r.situacao === "pago" ? linkWhats(`Olá! Sou da ${f.empresa} e acabei de garantir a cota A Mais Excelente do AME 27 (código ${r.id}). Quero combinar a mesa ou estande.`) : null,
  });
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
