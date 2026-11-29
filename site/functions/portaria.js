// /portaria: leitura dos QR codes na entrada do evento, pelo celular da equipe.
// Senha: PORTARIA_KEY (se não existir, usa a ADMIN_KEY). Assim a equipe da entrada não vê o painel de vendas.
import { logado, senhaCerta, entra, sai, telaSenha, lerFormulario, ESTILO } from "./api/_lib/sessao.js";

export async function onRequestGet({ request, env }) {
  if (!(await logado(request, env, "port"))) return telaSenha({ titulo: "Portaria", acao: "/portaria" });
  return new Response(PAGINA, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

export async function onRequestPost({ request, env }) {
  const f = await lerFormulario(request);
  if (f.get("acao") === "sair") return sai("port", "/portaria");
  if (senhaCerta(env, "port", f.get("chave"))) return entra(env, "port", "/portaria");
  await new Promise((r) => setTimeout(r, 700));
  return telaSenha({ titulo: "Portaria", acao: "/portaria", erro: true });
}

const PAGINA = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#48281C"><title>Portaria · AME 27</title>
<style>${ESTILO}
body{background:var(--choc);color:var(--beach);min-height:100vh}
.bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px}
.bar b{font:400 22px/1 Georgia,serif}.cnt{font-size:13px;opacity:.85}.cnt strong{font-size:18px}
.bar form button{background:none;border:1px solid rgba(245,241,230,.4);color:var(--beach);padding:9px 10px}
.cam{position:relative;margin:0 16px;aspect-ratio:1;max-height:52vh;background:#1d0f0a;overflow:hidden}
.cam video{width:100%;height:100%;object-fit:cover;display:block}
.cam i{position:absolute;inset:16%;border:2px solid rgba(245,241,230,.85);box-shadow:0 0 0 999px rgba(0,0,0,.25)}
.cam .liga{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:20px}
.cam .liga button{background:var(--pink);color:var(--choc)}
.cam .liga[hidden]{display:none}
.res{margin:14px 16px 0;padding:18px 18px 16px;min-height:132px;background:rgba(245,241,230,.08);transition:background .25s}
.res .st{font-size:12px;letter-spacing:.2em;text-transform:uppercase;font-weight:600}
.res .nm{font:400 30px/1.1 Georgia,serif;margin:8px 0 4px}.res .dt{font-size:14px;opacity:.9}
.res.ok{background:#2F7A43;color:#fff}.res.usado{background:#C98A1B;color:#1d0f0a}.res.invalido{background:#B23A2E;color:#fff}.res.teste{background:#3D5A99;color:#fff}
.res .acts{display:flex;gap:8px;margin-top:12px}.res .acts button{background:rgba(0,0,0,.25);color:inherit;padding:10px 12px}
.bus{margin:18px 16px 40px}.bus h2{font:400 20px/1.2 Georgia,serif;margin:0 0 8px}
.bus input{background:var(--paper)}
.it{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid rgba(245,241,230,.15)}
.it small{display:block;opacity:.7}.it button{background:var(--pink);color:var(--choc);padding:10px 12px;flex:none}.it em{font-style:normal;color:#E9B44C;font-size:13px}
</style></head><body>
<div class="bar"><b>Portaria</b><span class="cnt">Dentro: <strong id="dentro">–</strong> de <span id="total">–</span></span><form method="post"><input type="hidden" name="acao" value="sair"><button>Sair</button></form></div>
<div class="cam"><video id="v" playsinline muted></video><i></i><div class="liga" id="liga"><div><p>Aponte a câmera para o QR code do ingresso.</p><button id="btLiga">Ligar câmera</button></div></div></div>
<div class="res" id="res"><div class="st">Pronto</div><div class="nm">Aguardando leitura</div><div class="dt">Confira sempre o documento com foto.</div></div>
<div class="bus"><h2>Sem QR code? Busque pelo nome</h2><input type="search" id="q" placeholder="Nome de quem vai entrar ou de quem comprou"><div id="lista"></div></div>
<canvas id="c" hidden></canvas>
<script src="/js/jsQR.js"></script>
<script>
(function () {
  var v = document.getElementById("v"), cv = document.getElementById("c"), ctx = cv.getContext("2d", { willReadFrequently: true });
  var res = document.getElementById("res"), ultimo = "", ultimoEm = 0, ocupado = false;
  function api(corpo) {
    return fetch("/api/portaria", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo), credentials: "same-origin" })
      .then(function (r) { return r.json(); }).then(function (j) { if (j.r === "sair") location.reload(); return j; });
  }
  function som(bom) {
    try { navigator.vibrate && navigator.vibrate(bom ? 120 : [80, 60, 80]); } catch (e) {}
    try { var a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = bom ? 880 : 220; o.connect(g); g.connect(a.destination); g.gain.value = .15; o.start(); o.stop(a.currentTime + (bom ? .15 : .35)); } catch (e) {}
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function mostra(j) {
    var st = { ok: "Entrada liberada", usado: "Já entrou", invalido: "Não liberar", teste: "Ingresso de teste", desfeito: "Desfeito" }[j.r] || "";
    res.className = "res " + (j.r || "");
    res.innerHTML = '<div class="st">' + st + "</div>" + (j.nome ? '<div class="nm">' + esc(j.nome) + "</div>" : '<div class="nm">' + esc(j.msg) + "</div>") +
      '<div class="dt">' + (j.nome ? esc(j.msg) + (j.idade != null ? " · " + j.idade + " anos" : "") + (j.comprador && j.comprador !== j.nome ? " · comprado por " + esc(j.comprador) : "") : "") + "</div>" +
      (j.r === "ok" ? '<div class="acts"><button data-desfaz="' + esc(j.codigo) + '">Desfazer</button></div>' : "");
    som(j.r === "ok");
    conta();
  }
  res.addEventListener("click", function (e) { var b = e.target.closest("[data-desfaz]"); if (!b) return; api({ acao: "desfazer", codigo: b.getAttribute("data-desfaz") }).then(function (j) { mostra(j); ultimo = ""; }); });
  function conta() { api({ acao: "contagem" }).then(function (j) { document.getElementById("dentro").textContent = j.dentro; document.getElementById("total").textContent = j.total; }); }
  conta(); setInterval(conta, 30000);

  function quadro() {
    if (v.readyState >= 2 && !ocupado) {
      var w = v.videoWidth, h = v.videoHeight, s = Math.min(w, h), k = Math.min(1, 640 / s);
      cv.width = Math.round(s * k); cv.height = Math.round(s * k);
      ctx.drawImage(v, (w - s) / 2, (h - s) / 2, s, s, 0, 0, cv.width, cv.height);
      var img = ctx.getImageData(0, 0, cv.width, cv.height), q = window.jsQR && jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
      if (q && q.data && !(q.data === ultimo && Date.now() - ultimoEm < 6000)) {
        ultimo = q.data; ultimoEm = Date.now(); ocupado = true;
        api({ acao: "ler", qr: q.data }).then(mostra).catch(function () { mostra({ r: "invalido", msg: "Sem internet. Tente de novo." }); }).then(function () { setTimeout(function () { ocupado = false; }, 1200); });
      }
    }
    requestAnimationFrame(quadro);
  }
  document.getElementById("btLiga").addEventListener("click", function () {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then(function (s) { v.srcObject = s; v.play(); document.getElementById("liga").hidden = true; requestAnimationFrame(quadro); })
      .catch(function () { mostra({ r: "invalido", msg: "Não deu para abrir a câmera. Libere a câmera para este site nas configurações do navegador." }); });
  });

  var q = document.getElementById("q"), lista = document.getElementById("lista"), t = 0;
  q.addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () {
    api({ acao: "buscar", q: q.value }).then(function (j) {
      lista.innerHTML = (j.itens || []).map(function (i) { return '<div class="it"><div>' + esc(i.nome) + "<small>" + (i.idade != null ? i.idade + " anos · " : "") + "comprado por " + esc(i.comprador) + "</small>" + (i.entrou ? "<em>Já entrou às " + esc(i.entrou) + "</em>" : "") + "</div>" + (i.entrou ? "" : '<button data-lib="' + esc(i.codigo) + '">Liberar</button>') + "</div>"; }).join("") || (q.value.trim().length > 1 ? '<p class="cnt">Ninguém com esse nome.</p>' : "");
    });
  }, 250); });
  lista.addEventListener("click", function (e) {
    var b = e.target.closest("[data-lib]"); if (!b) return;
    if (!confirm("Conferiu o documento com foto?")) return;
    api({ acao: "liberar", codigo: b.getAttribute("data-lib") }).then(function (j) { mostra(j); q.dispatchEvent(new Event("input")); window.scrollTo({ top: 0, behavior: "smooth" }); });
  });
})();
</script></body></html>`;
