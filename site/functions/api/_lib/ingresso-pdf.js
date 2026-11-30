// Monta o ingresso em PDF, com o QR code, no tamanho de tela de celular.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import qrcode from "qrcode-generator";

const CHOC = rgb(72 / 255, 40 / 255, 28 / 255);
const BEACH = rgb(245 / 255, 241 / 255, 230 / 255);
const PINK = rgb(243 / 255, 201 / 255, 213 / 255);
const PAPER = rgb(251 / 255, 248 / 255, 242 / 255);
const W = 340, H = 620;

function centro(page, texto, y, fonte, tam, cor, espaco = 0) {
  const largura = fonte.widthOfTextAtSize(texto, tam) + espaco * (texto.length - 1);
  let x = (W - largura) / 2;
  if (!espaco) return page.drawText(texto, { x, y, size: tam, font: fonte, color: cor });
  for (const ch of texto) {
    page.drawText(ch, { x, y, size: tam, font: fonte, color: cor });
    x += fonte.widthOfTextAtSize(ch, tam) + espaco;
  }
}

// quebra um texto em linhas que cabem na largura
function linhas(texto, fonte, tam, max) {
  const out = [];
  let atual = "";
  for (const p of texto.split(" ")) {
    const t = atual ? atual + " " + p : p;
    if (fonte.widthOfTextAtSize(t, tam) > max && atual) { out.push(atual); atual = p; } else atual = t;
  }
  if (atual) out.push(atual);
  return out;
}

/**
 * @param ingressos [{ codigo, nome, qr }]  qr = conteúdo do QR code
 * @param logoPng   bytes do logo claro (PNG)
 */
export async function pdfIngressos(ingressos, logoPng) {
  const doc = await PDFDocument.create();
  doc.setTitle("Ingresso AME 27");
  doc.setAuthor("AME · A Mais Excelente");
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const neg = await doc.embedFont(StandardFonts.HelveticaBold);
  // JPG é só copiado para dentro do PDF (PNG precisaria ser descompactado, o que gasta muito processamento)
  const logo = logoPng ? (logoPng[0] === 0xff && logoPng[1] === 0xd8 ? await doc.embedJpg(logoPng) : await doc.embedPng(logoPng)) : null;

  for (const ing of ingressos) {
    const page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: BEACH });

    // topo escuro com o logo
    page.drawRectangle({ x: 0, y: H - 190, width: W, height: 190, color: CHOC });
    if (logo) {
      const lw = 170, lh = (logo.height / logo.width) * lw;
      page.drawImage(logo, { x: (W - lw) / 2, y: H - 70 - lh, width: lw, height: lh });
    } else {
      centro(page, "ame", H - 110, neg, 44, BEACH);
    }
    centro(page, "A MAIS EXCELENTE · 2ª EDIÇÃO", H - 150, reg, 8, PINK, 1.6);
    page.drawRectangle({ x: 0, y: H - 194, width: W, height: 4, color: PINK });

    // quem vai
    centro(page, "PARTICIPANTE", H - 228, reg, 8, CHOC, 1.6);
    const ls = linhas(ing.nome, neg, 17, W - 48);
    ls.slice(0, 2).forEach((l, i) => centro(page, l, H - 254 - i * 21, neg, 17, CHOC));
    const base = H - 254 - (Math.min(ls.length, 2) - 1) * 21;

    centro(page, "20 de março de 2027 · 13h30 às 18h15", base - 28, reg, 10.5, CHOC);
    centro(page, "Vila de Abrantes, Camaçari - BA", base - 44, reg, 9, CHOC);
    centro(page, "Local exato: enviado por e-mail e no Instagram @amexcelente", base - 57, reg, 8, CHOC);

    // QR code
    const qr = qrcode(0, "M");
    qr.addData(ing.qr);
    qr.make();
    const n = qr.getModuleCount();
    const lado = 176, cel = lado / n, x0 = (W - lado) / 2, y0 = 92;
    page.drawRectangle({ x: x0 - 12, y: y0 - 12, width: lado + 24, height: lado + 24, color: PAPER });
    // o QR inteiro vira um único desenho (bem mais leve do que um retângulo por quadradinho)
    let d = "";
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (!qr.isDark(r, c)) { c++; continue; }
        let f = c; while (f < n && qr.isDark(r, f)) f++;
        d += `M${(c * cel).toFixed(2)} ${(r * cel).toFixed(2)}h${((f - c) * cel + 0.15).toFixed(2)}v${(cel + 0.15).toFixed(2)}h-${((f - c) * cel + 0.15).toFixed(2)}z`;
        c = f;
      }
    }
    page.drawSvgPath(d, { x: x0, y: y0 + lado, color: CHOC });

    centro(page, "AME27-" + ing.codigo, y0 - 32, neg, 11, CHOC, 1.2);
    if (ing.teste) {
      page.drawRectangle({ x: 0, y: H - 214, width: W, height: 20, color: PINK });
      centro(page, "INGRESSO DE TESTE · NÃO VALE ENTRADA", H - 207, neg, 8.5, CHOC, 1.2);
    }
    centro(page, "Apresente este QR code e um documento com foto na entrada.", 34, reg, 7.5, CHOC);
    centro(page, "Cada QR code vale uma entrada. Não compartilhe este arquivo.", 22, reg, 7.5, CHOC);
  }
  return await doc.save({ useObjectStreams: false });
}
