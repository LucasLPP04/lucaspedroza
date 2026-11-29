// POST /api/evento: contagem anônima para o funil de vendas (nenhum dado pessoal é guardado).
//   { t: "visita" }  uma visita ao site (uma por sessão do navegador)
//   { t: "abriu" }   alguém abriu o formulário "Finalizar pedido"
const TIPOS = ["visita", "abriu"];

export async function onRequestPost({ request, env }) {
  try {
    const texto = (await request.text()).slice(0, 200);
    const { t } = JSON.parse(texto || "{}");
    if (TIPOS.includes(t)) {
      const dia = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // dia no horário da Bahia
      await env.DB.prepare("INSERT INTO contagens (dia, tipo, n) VALUES (?, ?, 1) ON CONFLICT (dia, tipo) DO UPDATE SET n = n + 1").bind(dia, t).run();
    }
  } catch { /* contagem nunca atrapalha o site */ }
  return new Response(null, { status: 204 });
}
