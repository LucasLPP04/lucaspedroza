// Agendador dos lembretes das camisas: chama o site 3 vezes por dia (9h, 12h e 15h, horário da Bahia).
// O site decide se hoje tem lembrete e nunca manda o mesmo lembrete duas vezes para a mesma pessoa.
export default {
  async scheduled(evento, env, ctx) {
    ctx.waitUntil(
      fetch("https://amaisexcelente.com.br/api/lembretes", { method: "POST", headers: { "x-chave": env.LEMBRETE_KEY, "Content-Type": "application/json" }, body: "{}" })
        .then((r) => r.text()).then((t) => console.log("lembretes:", t))
    );
  },
  async fetch() {
    return new Response("Agendador dos lembretes do AME 27.", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  },
};
