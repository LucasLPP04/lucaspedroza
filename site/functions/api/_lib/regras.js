// Regras do pedido: preços, prazos e validação dos dados.
// O preço é sempre calculado aqui no servidor; o valor que vem do navegador é ignorado.

export const PRECO = { ingresso: 97, camisa: 70, combo: 120 };

// preço de cada ingresso conforme a quantidade no mesmo pedido: 1 = 97, 2 = 85, 3 = 75, 4 ou mais = 70
export const FAIXAS = [
  { min: 4, preco: 70, nome: "A Mais Excelente" },
  { min: 3, preco: 75, nome: "Trio" },
  { min: 2, preco: 85, nome: "Casadinha" },
  { min: 0, preco: 97, nome: "" },
];
export const faixa = (n) => FAIXAS.find((f) => n >= f.min);
export const TAMANHOS = ["P", "M", "G", "GG", "XG"];
export const CORES = ["rosa", "marrom"];
export const LIMITE_ITENS = 100; // trava de segurança por pedido
// pedidos de camisa até 06/03/2027, 23h59 no horário da Bahia (UTC-3)
export const PRAZO_CAMISAS = Date.parse("2027-03-07T02:59:59Z");
export const DIA_DO_EVENTO = { y: 2027, m: 3, d: 20 };
export const IDADE_MINIMA = 16;

// cupom = { codigo, percentual, ingressos } já conferido no banco; só vale com a quantidade exata de ingressos
export function calcula(nIngressos, camisas, cupom) {
  let rosa = 0, marrom = 0;
  for (const c of camisas) c.cor === "rosa" ? rosa++ : marrom++;
  const combos = Math.min(rosa, marrom);
  const avulsas = camisas.length - 2 * combos;
  const fx = faixa(nIngressos);
  const ingressos = nIngressos * fx.preco;
  const desconto = cupom && nIngressos === cupom.ingressos ? Math.round(ingressos * cupom.percentual) / 100 : 0;
  const total = Math.round((ingressos - desconto + combos * PRECO.combo + avulsas * PRECO.camisa) * 100) / 100;
  return { combos, avulsas, total, nIngressos, precoIngresso: fx.preco, faixa: fx.nome, desconto, cupom: desconto ? cupom.codigo : null };
}

export const soDigitos = (v) => String(v || "").replace(/\D/g, "");

export function cpfValido(c) {
  c = soDigitos(c);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (let n = 9; n < 11; n++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += +c[i] * (n + 1 - i);
    if ((s * 10) % 11 % 10 !== +c[n]) return false;
  }
  return true;
}

function idadeNoDia(nasc) {
  const [y, m, d] = nasc.split("-").map(Number);
  let a = DIA_DO_EVENTO.y - y;
  if (m > DIA_DO_EVENTO.m || (m === DIA_DO_EVENTO.m && d > DIA_DO_EVENTO.d)) a--;
  return a;
}

function dataValida(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && dt.getTime() < Date.now();
}

// Confere e limpa os dados de uma pessoa. Devolve { ok, pessoa } ou { ok:false, erro }.
export function limpaPessoa(p, comIngresso, rotulo) {
  if (!p || typeof p !== "object") return { ok: false, erro: `Faltam os dados ${rotulo}.` };
  const nome = String(p.nome || "").trim().replace(/\s+/g, " ").slice(0, 120);
  const cpf = soDigitos(p.cpf);
  const nasc = String(p.nasc || "");
  const tel = soDigitos(p.tel);
  const email = String(p.email || "").trim().toLowerCase().slice(0, 160);
  if (nome.split(" ").filter((w) => w.length > 1).length < 2) return { ok: false, erro: `Confira o nome completo ${rotulo}.` };
  if (!cpfValido(cpf)) return { ok: false, erro: `Confira o CPF ${rotulo}.` };
  if (!dataValida(nasc)) return { ok: false, erro: `Confira a data de nascimento ${rotulo}.` };
  if (comIngresso && idadeNoDia(nasc) < IDADE_MINIMA) return { ok: false, erro: `A idade mínima no dia do evento é ${IDADE_MINIMA} anos. Confira a data de nascimento ${rotulo}.` };
  if (tel.length < 10 || tel.length > 11) return { ok: false, erro: `Confira o telefone ${rotulo}.` };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, erro: `Confira o e-mail ${rotulo}.` };
  return { ok: true, pessoa: { nome, cpf, nasc, tel, email } };
}

// Pessoa de um ingresso: só nome completo e data de nascimento (com a idade mínima).
export function limpaIngresso(p, rotulo) {
  if (!p || typeof p !== "object") return { ok: false, erro: `Faltam os dados ${rotulo}.` };
  const nome = String(p.nome || "").trim().replace(/\s+/g, " ").slice(0, 120);
  const nasc = String(p.nasc || "");
  if (nome.split(" ").filter((w) => w.length > 1).length < 2) return { ok: false, erro: `Confira o nome completo ${rotulo}.` };
  if (!dataValida(nasc)) return { ok: false, erro: `Confira a data de nascimento ${rotulo}.` };
  if (idadeNoDia(nasc) < IDADE_MINIMA) return { ok: false, erro: `A idade mínima no dia do evento é ${IDADE_MINIMA} anos. Confira a data de nascimento ${rotulo}.` };
  return { ok: true, pessoa: { nome, nasc } };
}

// Confere o pedido inteiro.
export function conferePedido(b, agora = Date.now()) {
  if (!b || typeof b !== "object") return { ok: false, erro: "Pedido inválido." };
  // (sem campo-armadilha: o preenchimento automático do celular preenchia e barrava compras de verdade; o limite por origem segura robôs)
  const ingressos = Array.isArray(b.ingressos) ? b.ingressos : [];
  const camisasIn = Array.isArray(b.camisas) ? b.camisas : [];
  if (!ingressos.length && !camisasIn.length) return { ok: false, erro: "O pedido está vazio." };
  if (ingressos.length > LIMITE_ITENS || camisasIn.length > LIMITE_ITENS) return { ok: false, erro: "Para pedidos tão grandes, fale com a gente pelo WhatsApp (71) 98638-4948." };
  if (camisasIn.length && agora > PRAZO_CAMISAS) return { ok: false, erro: "Os pedidos de camisa terminaram em 06/03." };

  const comprador = limpaPessoa(b.comprador, false, "de quem está comprando");
  if (!comprador.ok) return comprador;

  const pessoas = [];
  for (let i = 0; i < ingressos.length; i++) {
    const r = limpaIngresso(ingressos[i], `do ingresso ${i + 1}`);
    if (!r.ok) return r;
    // se o ingresso é de quem comprou, guarda também os dados de contato dele
    const c = comprador.pessoa;
    const dela = r.pessoa.nome.toLowerCase() === c.nome.toLowerCase() && r.pessoa.nasc === c.nasc;
    pessoas.push(dela ? { ...c } : { nome: r.pessoa.nome, nasc: r.pessoa.nasc, cpf: "", tel: "", email: "" });
  }

  const camisas = [];
  for (const c of camisasIn) {
    if (!c || !CORES.includes(c.cor) || !TAMANHOS.includes(c.tam)) return { ok: false, erro: "Confira a cor e o tamanho das camisas." };
    camisas.push({ cor: c.cor, tam: c.tam });
  }
  const entrega = camisas.length ? "retirada" : null;

  return { ok: true, comprador: comprador.pessoa, ingressos: pessoas, camisas, entrega, novidades: !!b.novidades };
}
