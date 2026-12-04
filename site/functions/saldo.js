// /saldo: o dinheiro do AME 27 numa tela de banco. Mesma senha do painel (só Lucas e Sara).
import { numeros } from "./api/_lib/extrato.js";
import { logado, senhaCerta, entra, sai, telaSenha, lerFormulario, esc } from "./api/_lib/sessao.js";

const brl = (v) => Number(v).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const diaBR = (d) => `${Number(d.slice(8, 10))} ${MES[Number(d.slice(5, 7)) - 1]}`;

export async function onRequestGet({ request, env }) {
  if (!(await logado(request, env, "adm"))) return telaSenha({ titulo: "Saldo", acao: "/saldo" });
  return tela(env);
}

export async function onRequestPost({ request, env }) {
  const f = await lerFormulario(request);
  if (f.get("acao") === "entrar") {
    if (senhaCerta(env, "adm", f.get("chave"))) return entra(env, "adm", "/saldo");
    await new Promise((r) => setTimeout(r, 700));
    return telaSenha({ titulo: "Saldo", acao: "/saldo", erro: true });
  }
  if (f.get("acao") === "sair") return sai("adm", "/saldo");
  return new Response(null, { status: 303, headers: { Location: "/saldo" } });
}

async function tela(env) {
  const n = await numeros(env);
  const pct = Math.round(n.R * 100);
  const ICONE = { Venda: "↓", Entrada: "↓", Gasto: "↑", "Devolução": "↑", Retirada: "⇄" };
  const CLASSE = { Venda: "in", Entrada: "in", Gasto: "out", "Devolução": "out", Retirada: "tr" };
  const dias = {};
  for (const x of [...n.L].reverse().slice(0, 80)) (dias[x.data] = dias[x.data] || []).push(x);
  const lista = Object.entries(dias).map(([d, xs]) => `<div class="dia">${esc(diaBR(d))}</div>` + xs.map((x) => {
    const sinal = CLASSE[x.tipo] === "in" ? "+ " : CLASSE[x.tipo] === "out" ? "− " : "";
    const sub = x.tipo === "Retirada" ? (x.valor < 0 ? "Sobra de volta ao Mercado Pago" : "Transferência para o caixa") : x.tipo === "Gasto" ? `${x.categoria}${x.quem ? " · " + x.quem : ""}${x.temNota ? "" : " · sem nota"}` : x.tipo === "Venda" ? `Venda · conta ${x.conta}` : x.tipo;
    return `<div class="mv ${CLASSE[x.tipo]}"><span class="ic">${ICONE[x.tipo] || "·"}</span><div class="tx"><b>${esc(x.descricao.replace(/^Venda no site · /, ""))}</b><small>${esc(sub)}</small></div><span class="v">${sinal}R$ ${brl(Math.abs(x.valor))}</span></div>`;
  }).join("")).join("");
  const contas = n.porConta.map((c) => `<div class="ln"><span>Mercado Pago · ${esc(c.nome)}</span><b class="m">R$ ${brl(c.saldoMP)}</b></div>`).join("");
  const planilha = env.PLANILHA_LINK ? `<a class="ac" href="${esc(env.PLANILHA_LINK)}" target="_blank" rel="noopener"><span>▦</span>Planilha</a>` : "";

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#48281C"><title>Saldo · AME 27</title>
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
:root{--choc:#48281C;--beach:#F5F1E6;--paper:#FBF8F2;--pink:#F3C9D5;--line:rgba(72,40,28,.12);--in:#137333;--out:#C5221F}
*{box-sizing:border-box}body{margin:0;background:var(--beach);color:var(--choc);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
.top{background:var(--choc);color:var(--beach);padding:calc(18px + env(safe-area-inset-top)) 20px 64px;border-radius:0 0 28px 28px}
.bar{display:flex;justify-content:space-between;align-items:center;max-width:520px;margin:0 auto}
.bar .k{font-size:11px;letter-spacing:.22em;text-transform:uppercase;opacity:.75}.bar form{margin:0}
.bar button{background:none;border:1px solid rgba(245,241,230,.3);color:var(--beach);padding:7px 12px;border-radius:99px;font-size:12px}
.sal{max-width:520px;margin:28px auto 0}.sal small{font-size:13px;opacity:.75}
.big{display:flex;align-items:center;gap:12px;margin-top:4px}.big b{font:500 40px/1.1 Georgia,serif;letter-spacing:-.01em}
.eye{background:rgba(245,241,230,.12);border:0;color:var(--beach);width:38px;height:38px;border-radius:50%;font-size:18px;cursor:pointer}
.hide .m{filter:blur(9px);user-select:none}
.sub2{display:flex;gap:18px;margin-top:10px;font-size:13px;opacity:.85;flex-wrap:wrap}
main{max-width:520px;margin:-40px auto 0;padding:0 16px 40px}
.card{background:var(--paper);border-radius:20px;padding:18px;box-shadow:0 14px 30px -20px rgba(30,14,8,.45);margin-bottom:14px}
.tri{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.tri div{display:flex;flex-direction:column;gap:2px}
.tri small{font-size:11.5px;opacity:.7;line-height:1.25}.tri b{font-size:16px}.tri .in b{color:var(--in)}.tri .out b{color:var(--out)}
.acs{display:flex;gap:10px;margin-bottom:14px}.ac{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;text-decoration:none;color:var(--choc);font-size:12.5px}
.ac span{width:54px;height:54px;border-radius:50%;background:var(--paper);display:grid;place-items:center;font-size:21px;box-shadow:0 10px 22px -16px rgba(30,14,8,.5)}
h2{font:400 19px/1.2 Georgia,serif;margin:4px 0 10px}
.ln{display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--line);font-size:14px}.ln:last-child{border:0}
.ln.res span{opacity:.75}
.dia{font-size:11px;letter-spacing:.16em;text-transform:uppercase;opacity:.6;margin:14px 0 4px}.dia:first-child{margin-top:0}
.mv{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)}
.ic{width:38px;height:38px;flex:none;border-radius:50%;display:grid;place-items:center;font-size:17px;font-weight:600}
.in .ic{background:#E6F4EA;color:var(--in)}.out .ic{background:#FCE8E6;color:var(--out)}.tr .ic{background:#ECEAE6;color:#6b5e58}
.tx{flex:1;min-width:0;display:flex;flex-direction:column}.tx b{font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tx small{opacity:.65;font-size:12.5px}
.v{font-weight:600;white-space:nowrap}.in .v{color:var(--in)}.out .v{color:var(--out)}.tr .v{color:#6b5e58;font-weight:500}
.vazio{opacity:.6;font-size:14px}.nota{font-size:12px;opacity:.6;margin-top:10px;line-height:1.4}
</style></head><body>
<div class="top" id="top"><div class="bar"><span class="k">AME 27 · caixa</span><form method="post"><input type="hidden" name="acao" value="sair"><button>Sair</button></form></div>
<div class="sal"><small>Saldo disponível</small>
<div class="big"><b class="m">R$ ${brl(n.disponivel)}</b><button class="eye" id="eye" aria-label="Esconder valores">◉</button></div>
<div class="sub2"><span>Saldo total <b class="m">R$ ${brl(n.saldo)}</b></span><span>Reserva ${pct}% <b class="m">R$ ${brl(n.guardar)}</b></span>${n.aLiberar ? `<span>A liberar <b class="m">R$ ${brl(n.aLiberar)}</b></span>` : ""}</div></div></div>
<main>
<div class="card tri"><div class="in"><small>Entrou</small><b class="m">R$ ${brl(n.entrou)}</b></div><div class="out"><small>Gasto</small><b class="m">R$ ${brl(n.gastos)}</b></div><div><small>Pode sair do Mercado Pago</small><b class="m">R$ ${brl(n.pode)}</b></div></div>
<div class="acs"><a class="ac" href="/painel#novoMov"><span>＋</span>Registrar</a><a class="ac" href="/painel?tipo=dinheiro"><span>⤓</span>Extrato</a>${planilha}<a class="ac" href="/painel#dinheiro"><span>☰</span>Painel</a></div>
<div class="card"><h2>Onde está o dinheiro</h2>${contas}<div class="ln"><span>Em caixa (com a organização)</span><b class="m">R$ ${brl(n.emCaixa)}</b></div>
<div class="ln res"><span>Dos quais é reserva (não mexer)</span><span class="m">R$ ${brl(n.guardar)}</span></div></div>
<div class="card"><h2>Movimentações</h2>${lista || '<p class="vazio">Nada por aqui ainda.</p>'}
<p class="nota">Verde entrou, vermelho saiu. Transferências entre o Mercado Pago e o caixa não mudam o saldo. Saldo disponível = saldo total − reserva de ${pct}%${n.aLiberar ? " − o que ainda não liberou" : ""}.</p></div>
</main>
<script>
(function(){var e=document.getElementById("eye"),k="ame-ocultar";
function set(h){document.body.classList.toggle("hide",h);e.textContent=h?"◎":"◉";e.setAttribute("aria-label",h?"Mostrar valores":"Esconder valores");try{localStorage.setItem(k,h?"1":"")}catch(x){}}
var h=false;try{h=!!localStorage.getItem(k)}catch(x){}set(h);e.addEventListener("click",function(){set(!document.body.classList.contains("hide"))});})();
</script></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
