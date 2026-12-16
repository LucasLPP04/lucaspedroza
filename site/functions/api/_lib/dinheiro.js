// Parte "Dinheiro" do painel: quanto pode ser retirado do Mercado Pago (sempre deixando a reserva),
// retiradas, gastos com a nota fiscal e outras entradas. Cada registro avisa a organização por e-mail.
import { brl, novoId, agoraISO } from "./util.js";
import { esc } from "./sessao.js";
import { contas } from "./mercadopago.js";
import { envia, moldura, p, organizacao } from "./email.js";
import { atualizaPlanilha } from "./planilha.js";

export const TIPOS = { gasto: "Gasto", retirada: "Retirada do Mercado Pago", volta: "Sobra devolvida ao Mercado Pago", entrada: "Outra entrada" };
const FEITO = { gasto: "Gasto registrado", retirada: "Retirada registrada", volta: "Devolução ao Mercado Pago registrada", entrada: "Entrada registrada" };
const CONTA_MP = (t) => t === "retirada" || t === "volta"; // movimentos entre o Mercado Pago e o caixa
export const CATEGORIAS = ["Local e estrutura", "Som, luz e telão", "Decoração", "Lanche e alimentação", "Camisas", "Brindes e caixinhas", "Divulgação", "Palestrantes e convidadas", "Transporte", "Taxas e serviços", "Outros"];
const FORMAS = ["Pix", "Dinheiro", "Cartão", "Transferência", "Boleto"];
const QUEM = ["Lucas", "Sara"];
const NOTA_MAX = 1800000; // o banco guarda até ~2 MB por registro; a foto é reduzida no celular antes de enviar

export const reserva = (env) => Math.min(Math.max(Number(env.RESERVA_PCT || 10), 0), 100) / 100;
const r2 = (v) => Math.round(v * 100) / 100;
const dataBR = (s) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s || "");
const hojeBahia = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

// "1.234,56" | "1234,56" | "1234.56" | "R$ 90" -> 1234.56
export function valorDe(s) {
  let t = String(s || "").replace(/[^\d,.-]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const v = Number(t);
  return Number.isFinite(v) ? r2(v) : NaN;
}

export async function movimentos(env) {
  try {
    const { results } = await env.DB.prepare("SELECT id, criado_em, data, tipo, valor, descricao, categoria, fornecedor, forma, conta, quem, nota_nome, nota_tipo, length(nota) AS nota_tam FROM movimentos WHERE apagado_em IS NULL ORDER BY data DESC, criado_em DESC").all();
    return results;
  } catch { return []; } // tabela ainda não criada
}

// Patrocínios pagos pelo site: o dinheiro está no Mercado Pago, como as vendas (mas sem reserva: não tem devolução)
export async function patrociniosPagos(env) {
  try {
    const { results } = await env.DB.prepare("SELECT id, valor, valor_liquido, libera_em, conta FROM patrocinios WHERE situacao = 'pago'").all();
    return results.map((r) => ({ id: r.id, patro: true, conta: r.conta || "Lucas", total: r.valor, valor_liquido: r.valor_liquido, valor_taxa: null, libera_em: r.libera_em }));
  } catch { return []; } // colunas novas ainda não criadas
}

// As contas: vendas líquidas, reserva, o que já liberou, o que já foi retirado e o que ainda pode sair.
export function resumo(env, pagos, movs) {
  const R = reserva(env), agora = new Date().toISOString();
  const nomes = [...new Set([...contas(env).map((c) => c.nome), ...pagos.map((x) => x.conta || "Lucas"), ...movs.filter((m) => CONTA_MP(m.tipo)).map((m) => m.conta || "Lucas")])];
  const porConta = nomes.map((nome) => {
    const v = pagos.filter((x) => (x.conta || "Lucas") === nome);
    const liq = (x) => (x.valor_liquido != null ? x.valor_liquido : x.total - (x.valor_taxa || 0));
    const liquido = r2(v.reduce((s, x) => s + liq(x), 0));
    const aLiberar = r2(v.filter((x) => x.libera_em && x.libera_em > agora).reduce((s, x) => s + liq(x), 0));
    // o que voltou do caixa para o Mercado Pago desconta do que foi retirado
    const retirado = r2(movs.filter((m) => CONTA_MP(m.tipo) && (m.conta || "Lucas") === nome).reduce((s, m) => s + (m.tipo === "volta" ? -m.valor : m.valor), 0));
    const guardar = r2(v.filter((x) => !x.patro).reduce((s, x) => s + liq(x), 0) * R); // reserva só sobre as vendas
    const pode = Math.max(0, r2(liquido - aLiberar - guardar - retirado));
    return { nome, vendas: v.length, liquido, aLiberar, guardar, retirado, pode, saldoMP: r2(liquido - retirado) };
  }).filter((c) => c.vendas || c.retirado || contas(env).some((x) => x.nome === c.nome));
  const soma = (k) => r2(porConta.reduce((s, c) => s + c[k], 0));
  const gastos = movs.filter((m) => m.tipo === "gasto");
  const entradas = r2(movs.filter((m) => m.tipo === "entrada").reduce((s, m) => s + m.valor, 0));
  const totalGastos = r2(gastos.reduce((s, m) => s + m.valor, 0));
  const retirado = soma("retirado");
  return {
    R, porConta, liquido: soma("liquido"), aLiberar: soma("aLiberar"), guardar: soma("guardar"), retirado, pode: soma("pode"),
    entradas, gastos: totalGastos, semNota: gastos.filter((m) => !m.nota_tam).length, nGastos: gastos.length,
    emCaixa: r2(retirado + entradas - totalGastos),
  };
}

export function secaoHtml(env, pagos, movs) {
  const s = resumo(env, pagos, movs), pct = Math.round(s.R * 100);
  const nomesConta = s.porConta.map((c) => c.nome);
  const linhasConta = s.porConta.map((c) => `<tr><td>${esc(c.nome)}</td><td class="r">${brl(c.liquido)}</td><td class="r">${c.aLiberar ? brl(c.aLiberar) : "·"}</td><td class="r">${brl(c.guardar)}</td><td class="r">${c.retirado ? brl(c.retirado) : "·"}</td><td class="r"><b>${brl(c.pode)}</b></td></tr>`).join("");
  const cat = {};
  for (const m of movs.filter((x) => x.tipo === "gasto")) cat[m.categoria || "Outros"] = r2((cat[m.categoria || "Outros"] || 0) + m.valor);
  const linhasCat = Object.entries(cat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${brl(v)}</td></tr>`).join("");
  const lista = movs.slice(0, 60).map((m) => {
    const sinal = m.tipo === "gasto" ? "−" : m.tipo === "entrada" ? "+" : "";
    const det0 = m.tipo === "volta" ? "para a conta " + (m.conta || "Lucas") : null;
    const det = m.tipo === "gasto" ? [m.categoria, m.fornecedor, m.forma].filter(Boolean).join(" · ") : m.tipo === "retirada" ? "da conta " + (m.conta || "Lucas") : det0 || [m.forma].filter(Boolean).join("");
    const nota = m.tipo !== "gasto" ? "" : m.nota_tam ? `<a href="?nota=${esc(m.id)}" target="_blank" rel="noopener">ver nota</a>` : '<span class="sem">sem nota</span>';
    return `<tr><td>${esc(dataBR(m.data))}</td><td><b>${esc(m.descricao)}</b><br><small>${esc(TIPOS[m.tipo] || m.tipo)}${det ? " · " + esc(det) : ""}${m.quem ? " · " + esc(m.quem) : ""}</small></td><td>${nota}</td><td class="r">${sinal}${brl(m.valor)}</td><td><form method="post" class="ap" data-d="${esc(m.descricao)}"><input type="hidden" name="acao" value="apagar-mov"><input type="hidden" name="id" value="${esc(m.id)}"><button class="mini" title="Apagar">×</button></form></td></tr>`;
  }).join("");
  const opc = (l, sel) => l.map((x) => `<option${x === sel ? " selected" : ""}>${esc(x)}</option>`).join("");
  return `
<h2 id="dinheiro">Dinheiro</h2>
<p class="sub" style="margin:0 0 10px">Regra: ${pct}% do valor líquido fica sempre guardado no Mercado Pago, para devoluções. Só sai o que já liberou e passa da reserva.</p>
<div class="grid">
<div class="c big"><small>Pode retirar agora</small><b>${brl(s.pode)}</b><small>já sem os ${pct}% da reserva e sem o que ainda não liberou</small></div>
<div class="c"><small>Reserva de ${pct}% (fica no Mercado Pago)</small><b>${brl(s.guardar)}</b></div>
<div class="c"><small>Ainda a liberar (cartão)</small><b>${brl(s.aLiberar)}</b></div>
<div class="c"><small>Já retirado</small><b>${brl(s.retirado)}</b></div>
<div class="c"><small>Gastos registrados</small><b>${brl(s.gastos)}</b><small>${s.nGastos} gasto(s)${s.semNota ? ` · <span class="sem">${s.semNota} sem nota</span>` : ""}</small></div>
<div class="c"><small>Em caixa (fora do Mercado Pago)</small><b>${brl(s.emCaixa)}</b><small>retirado${s.entradas ? " + outras entradas" : ""} − gastos</small></div>
</div>
<div class="wrap"><table><tr><th>Conta</th><th class="r">Líquido</th><th class="r">A liberar</th><th class="r">Reserva</th><th class="r">Retirado</th><th class="r">Pode retirar</th></tr>${linhasConta}</table></div>
<details class="novo" id="novoMov"><summary>Registrar gasto, retirada ou entrada</summary>
<form method="post" enctype="multipart/form-data" id="fMov"><input type="hidden" name="acao" value="mov">
<div class="tipos">${Object.entries(TIPOS).map(([k, n], i) => `<label><input type="radio" name="tipo" value="${k}"${i ? "" : " checked"}> ${esc(n)}</label>`).join("")}</div>
<div class="f2"><label>Data<input type="date" name="data" value="${hojeBahia()}" required></label><label>Valor (R$)<input type="text" name="valor" inputmode="decimal" placeholder="0,00" required></label></div>
<label>Descrição<input type="text" name="descricao" maxlength="140" placeholder="Ex.: caixinhas para as convidadas" required></label>
<div class="so-gasto f2"><label>Categoria<select name="categoria">${opc(CATEGORIAS)}</select></label><label>Fornecedor<input type="text" name="fornecedor" maxlength="100" placeholder="Loja ou pessoa"></label></div>
<div class="so-ge f2"><label>Pago com<select name="forma">${opc(FORMAS)}</select></label><label>Quem pagou<select name="quem">${opc(QUEM, "Sara")}</select></label></div>
<div class="so-ret f2"><label><span class="so-r1">Saiu da conta</span><span class="so-v1">Voltou para a conta</span><select name="conta">${opc(nomesConta.length ? nomesConta : ["Lucas"])}</select></label><label><span class="so-r1">Quem retirou</span><span class="so-v1">Quem devolveu</span><select name="quem_r">${opc(QUEM)}</select></label></div>
<label class="so-gasto">Nota fiscal ou comprovante (foto ou PDF)<input type="file" name="nota" accept="image/*,application/pdf"></label>
<p class="sub so-ret so-r1" style="margin:0">Pode retirar agora: <b>${brl(s.pode)}</b>. Lembrete da Sara: juntar e retirar de uma vez, não de pouquinho.</p>
<p class="sub so-v1" style="margin:0">Use quando sobrar dinheiro de uma retirada e ele voltar para o Mercado Pago (ex.: Pix de volta). Não conta como entrada nova.</p>
<button type="submit">Registrar</button><p class="sub" id="movMsg" style="margin:0"></p>
</form></details>
<h2 style="font-size:18px">Movimentos (${movs.length})</h2>
<div class="wrap scroll"><table><tr><th>Data</th><th>Descrição</th><th>Nota</th><th class="r">Valor</th><th></th></tr>${lista || '<tr><td colspan="5">Nada registrado ainda.</td></tr>'}</table></div>
${linhasCat ? `<h2 style="font-size:18px">Gastos por categoria</h2><div class="wrap"><table><tr><th>Categoria</th><th class="r">Total</th></tr>${linhasCat}<tr><td><b>Total</b></td><td class="r"><b>${brl(s.gastos)}</b></td></tr></table></div>` : ""}
<div class="dl"><a class="bt" href="/saldo">Ver o saldo (tela de banco)</a>${env.PLANILHA_LINK ? `<a class="bt" href="${esc(env.PLANILHA_LINK)}" target="_blank" rel="noopener">Abrir a planilha do Google</a>` : ""}<a class="bt" href="?tipo=dinheiro">Baixar planilha (CSV)</a></div>
<form method="post" class="lin"><input type="hidden" name="acao" value="planilha"><button>Atualizar a planilha do Google agora</button></form><p class="sub" style="margin:6px 0 0">Ela já se atualiza sozinha a cada registro. Use só se algo não apareceu lá.</p>`;
}

export const ESTILO_DINHEIRO = `
.novo [hidden]{display:none!important}.novo{background:var(--paper);margin-top:12px;padding:0 16px}.novo summary{cursor:pointer;padding:16px 0;font-weight:500}
.novo form{display:flex;flex-direction:column;gap:12px;padding-bottom:18px}.novo label{display:flex;flex-direction:column;gap:6px;font-size:13px}
.novo select,.novo input[type=date],.novo input[type=file]{width:100%;height:48px;padding:0 12px;border:1px solid rgba(72,40,28,.3);background:var(--beach);color:var(--choc);font-size:16px;border-radius:0}
.novo input[type=file]{padding:10px 12px;height:auto}.tipos{display:flex;flex-wrap:wrap;gap:8px 16px}.tipos label{flex-direction:row;align-items:center;font-size:15px}
.f2{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:520px){.f2{grid-template-columns:1fr}}
.sem{color:#a0412d}button.mini{padding:4px 10px;font-size:16px;background:none;color:var(--choc);border:1px solid var(--line)}`;

// Esconde os campos que não valem para o tipo escolhido e reduz a foto da nota antes de enviar.
export const SCRIPT_DINHEIRO = `
(function(){var f=document.getElementById("fMov");if(!f)return;
function tipo(){var t=f.querySelector("input[name=tipo]:checked").value;
[].forEach.call(f.querySelectorAll(".so-gasto"),function(e){e.hidden=t!=="gasto"});
[].forEach.call(f.querySelectorAll(".so-ret"),function(e){e.hidden=t!=="retirada"&&t!=="volta"});
[].forEach.call(f.querySelectorAll(".so-r1"),function(e){e.hidden=t!=="retirada"});
[].forEach.call(f.querySelectorAll(".so-v1"),function(e){e.hidden=t!=="volta"});
[].forEach.call(f.querySelectorAll(".so-ge"),function(e){e.hidden=t==="retirada"||t==="volta"});}
f.addEventListener("change",tipo);tipo();
function reduz(file){return new Promise(function(ok){if(!/^image\\//.test(file.type)){ok(file);return}
var img=new Image(),u=URL.createObjectURL(file);img.onload=function(){var m=1600,w=img.naturalWidth,h=img.naturalHeight,k=Math.min(1,m/Math.max(w,h));
var c=document.createElement("canvas");c.width=Math.round(w*k);c.height=Math.round(h*k);c.getContext("2d").drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(u);
c.toBlob(function(b){ok(b?new File([b],(file.name||"nota").replace(/\\.[^.]+$/,"")+".jpg",{type:"image/jpeg"}):file)},"image/jpeg",.72)};img.onerror=function(){ok(file)};img.src=u;});}
f.addEventListener("submit",function(e){e.preventDefault();var msg=document.getElementById("movMsg"),bt=f.querySelector("button[type=submit]");
if(!/\\d/.test(f.valor.value)){msg.textContent="Informe o valor.";return}
bt.disabled=true;msg.textContent="Registrando…";var fd=new FormData(f),file=f.nota&&f.nota.files[0];
var t=f.querySelector("input[name=tipo]:checked").value;if(t==="retirada"||t==="volta")fd.set("quem",f.quem_r.value);
(file&&t==="gasto"?reduz(file):Promise.resolve(null)).then(function(n){if(n)fd.set("nota",n,n.name);else fd.delete("nota");
return fetch(f.action||location.pathname,{method:"POST",body:fd,credentials:"same-origin"});})
.then(function(r){location.href=r.url||"/painel";}).catch(function(){bt.disabled=false;msg.textContent="Não deu para registrar. Confira a internet e tente de novo."});});
[].forEach.call(document.querySelectorAll("form.av"),function(a){a.addEventListener("submit",function(e){if(!confirm("Enviar o aviso da nova data e do local para todas que já compraram?"))e.preventDefault();});});
[].forEach.call(document.querySelectorAll("form.ap"),function(a){a.addEventListener("submit",function(e){if(!confirm("Apagar \\""+a.getAttribute("data-d")+"\\"?"))e.preventDefault();});});
if(location.hash==="#dinheiro"){var d=document.getElementById("dinheiro");if(d)d.scrollIntoView();}
})();`;

// POST acao=mov: registra o movimento e avisa a organização (com a nota em anexo)
export async function registra(env, f, pagos) {
  const tipo = String(f.get("tipo") || "");
  if (!TIPOS[tipo]) return "Escolha o tipo.";
  const valor = valorDe(f.get("valor"));
  if (!(valor > 0) || valor > 1000000) return "Confira o valor.";
  const data = String(f.get("data") || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return "Confira a data.";
  const descricao = String(f.get("descricao") || "").trim().replace(/\s+/g, " ").slice(0, 140);
  if (descricao.length < 2) return "Escreva uma descrição.";
  const txt = (k, n = 100) => String(f.get(k) || "").trim().replace(/\s+/g, " ").slice(0, n) || null;
  const m = { id: novoId(10), criado_em: agoraISO(), data, tipo, valor, descricao, categoria: null, fornecedor: null, forma: null, conta: null, quem: QUEM.includes(f.get("quem")) ? f.get("quem") : null, nota_nome: null, nota_tipo: null, nota: null };
  if (tipo === "gasto") { m.categoria = CATEGORIAS.includes(f.get("categoria")) ? f.get("categoria") : "Outros"; m.fornecedor = txt("fornecedor"); }
  if (!CONTA_MP(tipo)) m.forma = FORMAS.includes(f.get("forma")) ? f.get("forma") : null;
  if (CONTA_MP(tipo)) m.conta = txt("conta", 40) || "Lucas";
  if (tipo === "volta") {
    const c = resumo(env, pagos, await movimentos(env)).porConta.find((x) => x.nome === m.conta);
    if (!c || valor > c.retirado + 0.005) return `Esse valor passa do que foi retirado da conta ${m.conta} (${brl(c ? c.retirado : 0)}). Confira.`;
  }
  if (tipo === "retirada") {
    const c = resumo(env, pagos, await movimentos(env)).porConta.find((x) => x.nome === m.conta);
    if (c && valor > c.pode + 0.005) return `Essa retirada passa do que pode sair da conta ${m.conta} agora (${brl(c.pode)}), mantendo a reserva de ${Math.round(reserva(env) * 100)}%. Confira o valor.`;
  }
  const arq = f.get("nota");
  if (tipo === "gasto" && arq && typeof arq === "object" && arq.size) {
    if (!/^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/.test(arq.type)) return "A nota precisa ser foto ou PDF.";
    if (arq.size > NOTA_MAX) return "O arquivo da nota é grande demais (máximo 1,8 MB). Tire a foto de novo ou envie um PDF menor.";
    m.nota = new Uint8Array(await arq.arrayBuffer()); m.nota_tipo = arq.type; m.nota_nome = String(arq.name || "nota").slice(0, 80);
  }
  await env.DB.prepare("INSERT INTO movimentos (id, criado_em, data, tipo, valor, descricao, categoria, fornecedor, forma, conta, quem, nota_nome, nota_tipo, nota) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(m.id, m.criado_em, m.data, m.tipo, m.valor, m.descricao, m.categoria, m.fornecedor, m.forma, m.conta, m.quem, m.nota_nome, m.nota_tipo, m.nota).run();

  await atualizaPlanilha(env, ["M-" + m.id]); // planilha do Google, com a nota no Drive

  // e-mail para a organização: registro de tudo, com a nota em anexo (fica guardada no e-mail também)
  let aviso = "";
  const para = organizacao(env);
  if (para.length) {
    try {
      const site = env.SITE_URL.replace(/\/$/, "");
      const linha = [m.categoria, m.fornecedor, m.forma, m.conta ? (tipo === "volta" ? "para a conta " : "da conta ") + m.conta : "", m.quem ? "por " + m.quem : ""].filter(Boolean).join(" · ");
      await envia(env, {
        para, assunto: `${TIPOS[tipo]}: ${brl(valor)} · ${descricao}`,
        html: moldura(env, FEITO[tipo],
          p(`<b>${brl(valor)}</b> · ${esc(descricao)}`) + p(`${esc(dataBR(data))}${linha ? " · " + esc(linha) : ""}`) +
          (tipo === "gasto" ? p(m.nota ? "A nota fiscal está em anexo." : "<b>Sem nota fiscal.</b> Assim que tiver, registre de novo com a foto e apague este.") : "") +
          p(`<a href="${site}/painel#dinheiro" style="color:#48281C">Abrir o painel</a>`)),
        anexos: m.nota ? [{ nome: m.nota_nome, bytes: m.nota }] : [],
      });
    } catch { aviso = " (o e-mail de aviso não saiu, mas o registro está salvo)"; }
  }
  return `${FEITO[tipo]}: ${brl(valor)}, ${descricao}${aviso}.`;
}

export async function apaga(env, id) {
  const r = await env.DB.prepare("UPDATE movimentos SET apagado_em = ? WHERE id = ? AND apagado_em IS NULL").bind(agoraISO(), String(id || "")).run();
  if (!(r.meta && r.meta.changes === 1)) return "Registro não encontrado.";
  await atualizaPlanilha(env, ["M-" + String(id)]);
  return "Registro apagado.";
}

export async function nota(env, id) {
  const m = await env.DB.prepare("SELECT nota, nota_tipo, nota_nome FROM movimentos WHERE id = ? AND nota IS NOT NULL").bind(String(id || "")).first();
  if (!m) return new Response("Nota não encontrada.", { status: 404 });
  const bytes = m.nota instanceof ArrayBuffer ? new Uint8Array(m.nota) : new Uint8Array(m.nota);
  return new Response(bytes, { headers: { "Content-Type": m.nota_tipo || "application/octet-stream", "Content-Disposition": `inline; filename="${String(m.nota_nome || "nota").replace(/[^\w.\- ]/g, "")}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

// planilha (CSV): todos os movimentos e o resumo
export function planilha(env, pagos, movs) {
  const s = resumo(env, pagos, movs);
  const num = (v) => Number(v).toFixed(2).replace(".", ",");
  const L = [["Data", "Tipo", "Descrição", "Categoria", "Fornecedor", "Pago com", "Conta do Mercado Pago", "Quem", "Valor (R$)", "Nota fiscal", "Registrado em"]];
  for (const m of [...movs].reverse()) L.push([dataBR(m.data), TIPOS[m.tipo] || m.tipo, m.descricao, m.categoria, m.fornecedor, m.forma, m.conta, m.quem, num(m.tipo === "gasto" || m.tipo === "volta" ? -m.valor : m.valor), m.tipo === "gasto" ? (m.nota_tam ? "sim" : "NÃO") : "", dataBR(m.criado_em.slice(0, 10))]);
  L.push([]);
  L.push(["RESUMO"]);
  L.push(["Vendas (valor líquido)", "", "", "", "", "", "", "", num(s.liquido)]);
  L.push([`Reserva de ${Math.round(s.R * 100)}% no Mercado Pago`, "", "", "", "", "", "", "", num(s.guardar)]);
  L.push(["Ainda a liberar (cartão)", "", "", "", "", "", "", "", num(s.aLiberar)]);
  L.push(["Já retirado", "", "", "", "", "", "", "", num(s.retirado)]);
  L.push(["Pode retirar agora", "", "", "", "", "", "", "", num(s.pode)]);
  L.push(["Outras entradas", "", "", "", "", "", "", "", num(s.entradas)]);
  L.push(["Gastos", "", "", "", "", "", "", "", num(-s.gastos)]);
  L.push(["Em caixa (fora do Mercado Pago)", "", "", "", "", "", "", "", num(s.emCaixa)]);
  return L;
}
