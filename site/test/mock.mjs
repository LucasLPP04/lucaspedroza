// Mercado Pago e Resend de mentira, para testar a compra inteira sem dinheiro de verdade.
import http from "node:http";
import fs from "node:fs";
const saida = process.argv[2] || "/tmp/ame-mock";
fs.mkdirSync(saida, { recursive: true });
const prefs = {}, pagamentos = {};
let n = 1000;
http.createServer((req, res) => {
  let corpo = "";
  req.on("data", (c) => (corpo += c));
  req.on("end", () => {
    const u = new URL(req.url, "http://x");
    // cada pagamento pertence a uma conta (a chave usada); outra conta não enxerga
    const tok = String(req.headers.authorization || "").replace("Bearer ", "");
    const j = (s, d) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
    if (req.method === "POST" && u.pathname === "/checkout/preferences") {
      const b = JSON.parse(corpo); const id = "pref-" + ++n; prefs[id] = b;
      fs.writeFileSync(`${saida}/preferencia.json`, JSON.stringify(b, null, 2));
      return j(201, { id, init_point: "https://mp.exemplo/checkout/" + id });
    }
    // simula a pessoa pagando: POST /teste/paga?ref=PEDIDO&status=approved&valor=264
    if (u.pathname === "/teste/paga") {
      const id = String(++n);
      pagamentos[id] = { id: +id, status: u.searchParams.get("status"), external_reference: u.searchParams.get("ref"), transaction_amount: +u.searchParams.get("valor"), payment_type_id: u.searchParams.get("tipo") || "bank_transfer", _token: u.searchParams.get("token") || "teste", money_release_date: u.searchParams.get("libera") || undefined, transaction_details: { net_received_amount: Math.round(+u.searchParams.get("valor") * 0.9901 * 100) / 100 } };
      return j(200, { id });
    }
    // simula a devolução: /teste/devolve?id=PAGAMENTO
    if (u.pathname === "/teste/devolve") { const pg = pagamentos[u.searchParams.get("id")]; if (pg) { if (u.searchParams.get("liquido")) { pg.status_detail = "partially_refunded"; pg.transaction_amount_refunded = pg.transaction_details.net_received_amount; } else { pg.status = "refunded"; pg.transaction_amount_refunded = pg.transaction_amount; } } return j(200, { ok: !!pg }); }
    let m = u.pathname.match(/^\/v1\/payments\/(\d+)$/);
    if (m) return pagamentos[m[1]] && pagamentos[m[1]]._token === tok ? j(200, pagamentos[m[1]]) : j(404, { message: "not found" });
    if (u.pathname === "/v1/payments/search") {
      const ref = u.searchParams.get("external_reference");
      return j(200, { results: Object.values(pagamentos).filter((p) => p.external_reference === ref && p._token === tok).reverse() });
    }
    if (req.method === "POST" && u.pathname === "/emails") {
      const b = JSON.parse(corpo);
      const k = fs.readdirSync(saida).filter((f) => f.startsWith("email")).length;
      fs.writeFileSync(`${saida}/email-${k}.html`, b.html);
      (b.attachments || []).forEach((a, i) => fs.writeFileSync(`${saida}/email-${k}-${i}-${a.filename}`, Buffer.from(a.content, "base64")));
      fs.appendFileSync(`${saida}/emails.log`, `${b.to} | ${b.subject} | ${(b.attachments || []).map((a) => a.filename).join(",")}\n`);
      return j(200, { id: "em" + k });
    }
    j(404, { erro: "rota de teste desconhecida " + u.pathname });
  });
}).listen(8799, () => console.log("mock em 8799"));
