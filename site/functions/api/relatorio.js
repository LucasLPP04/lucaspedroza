// Endereço antigo dos relatórios: agora tudo fica em /painel, com tela de senha.
export const onRequest = ({ request }) => {
  const tipo = new URL(request.url).searchParams.get("tipo");
  return new Response(null, { status: 302, headers: { Location: "/painel" + (tipo ? "?tipo=" + encodeURIComponent(tipo) : ""), "Cache-Control": "no-store" } });
};
