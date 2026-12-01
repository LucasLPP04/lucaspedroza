/**
 * AME 27 · Controle financeiro (Google Planilhas)
 *
 * O site manda cada venda, devolução, gasto, entrada e retirada para cá, e a planilha se atualiza sozinha.
 * As notas fiscais vão para a pasta "Notas fiscais AME 27", ao lado da planilha, com o link na linha do gasto.
 *
 * Como instalar (no computador):
 *   1. Na planilha: Extensões → Apps Script. Apague o que estiver lá e cole este código. Salve.
 *   2. Escolha a função "configurar" no topo e toque em Executar. Autorize com a sua conta Google.
 *   3. Implantar → Nova implantação → tipo "App da Web".
 *        Executar como: Eu   ·   Quem pode acessar: Qualquer pessoa
 *      Copie o "URL do app da Web" e mande para o Claude, que liga o site na planilha.
 */
const CHAVE = "__CHAVE__"; // a mesma chave do segredo PLANILHA_CHAVE do site
const ABA = "Controle";
const L1 = 9; // primeira linha de lançamentos
const CAB = ["Data", "Tipo", "Descrição", "Categoria", "Quem", "Valor", "Nota fiscal", "Situação", "Código"];
const COR = {
  choc: "#48281C", creme: "#F5F1E6", rosa: "#F3C9D5",
  verde: "#137333", fundoVerde: "#E6F4EA", vermelho: "#C5221F", fundoVermelho: "#FCE8E6", cinza: "#5F6368", fundoCinza: "#F1F3F4",
};
const MOEDA = '"R$" #,##0.00;-"R$" #,##0.00';

function aba_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(ABA) || ss.getSheets()[0].setName(ABA);
}

// Monta o topo (totais) e o cabeçalho. Pode rodar de novo sem perder os lançamentos.
function configurar() {
  const sh = aba_();
  const F = (t) => `SUMIFS($F$${L1}:$F,$B$${L1}:$B,"${t}",$H$${L1}:$H,"<>Apagado")`;
  sh.getRange("A1:I7").breakApart().clear();
  sh.getRange("A1:I1").merge().setValue("AME 27 · Controle financeiro").setBackground(COR.choc).setFontColor(COR.creme).setFontSize(18).setFontFamily("Georgia").setVerticalAlignment("middle");
  sh.setRowHeight(1, 46);
  sh.getRange("A2:I2").merge().setValue("Atualiza sozinha a cada venda, gasto e retirada registrados no site. Verde: dinheiro que entrou. Vermelho: dinheiro que saiu. Cinza: transferência entre contas (não muda o saldo).").setFontColor(COR.cinza).setFontSize(9).setWrap(true);
  sh.setRowHeight(2, 34);
  // um quadro de total: rótulo na linha 4, valor na linha 5
  const card = (cols, rotulo, formula, cor, fundo) => {
    sh.getRange(cols.replace(/:/, "4:") + "4").merge().setValue(rotulo).setFontSize(8).setFontColor(cor).setBackground(fundo).setFontWeight("bold");
    sh.getRange(cols.replace(/:/, "5:") + "5").merge().setFormula(formula).setNumberFormat(MOEDA).setFontSize(20).setFontColor(cor).setBackground(fundo).setFontWeight("bold");
  };
  card("A:B", "TOTAL QUE ENTROU", `=${F("Venda")}+${F("Entrada")}`, COR.verde, COR.fundoVerde);
  card("C:D", "RESERVA DE 10% (FICA NO MERCADO PAGO)", `=ROUND((${F("Venda")}+${F("Devolução")})*0.1,2)`, "#8A5A00", "#FEF7E0");
  card("E:F", "TOTAL GASTO", `=-${F("Gasto")}`, COR.vermelho, COR.fundoVermelho);
  card("G:I", "SALDO FINAL", `=A5+${F("Devolução")}-E5`, COR.creme, COR.choc);
  sh.setRowHeight(5, 40);
  sh.getRange("A6").setValue("Devoluções").setFontSize(9).setFontColor(COR.cinza);
  sh.getRange("B6").setFormula(`=-${F("Devolução")}`).setNumberFormat(MOEDA).setFontSize(9).setFontColor(COR.vermelho);
  sh.getRange("G6:H6").merge().setValue("Disponível para gastar (saldo sem os 10%)").setFontSize(9).setFontColor(COR.cinza).setHorizontalAlignment("right");
  sh.getRange("I6").setFormula("=G5-C5").setNumberFormat(MOEDA).setFontWeight("bold").setFontColor(COR.choc);
  sh.getRange(8, 1, 1, CAB.length).setValues([CAB]).setBackground(COR.rosa).setFontColor(COR.choc).setFontWeight("bold").setFontSize(9);
  sh.setFrozenRows(8);
  [92, 86, 340, 150, 70, 110, 90, 80, 110].forEach((w, i) => sh.setColumnWidth(i + 1, w));
  sh.hideColumns(9);
  pasta_();
  SpreadsheetApp.getActiveSpreadsheet().toast("Planilha pronta. Agora: Implantar → Nova implantação → App da Web.", "AME 27", 8);
}

function pasta_() {
  const arq = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId());
  const pai = arq.getParents().hasNext() ? arq.getParents().next() : DriveApp.getRootFolder();
  const it = pai.getFoldersByName("Notas fiscais AME 27");
  return it.hasNext() ? it.next() : pai.createFolder("Notas fiscais AME 27");
}

function saida_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() { return saida_({ ok: true, oi: "AME 27" }); }

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (er) { return saida_({ ok: false, erro: "corpo inválido" }); }
  if (!b || b.chave !== CHAVE) return saida_({ ok: false, erro: "chave errada" });
  const trava = LockService.getScriptLock();
  trava.waitLock(30000);
  try {
    const sh = aba_();
    if (sh.getRange(8, 1).getValue() !== "Data") configurar();
    const ult = Math.max(sh.getLastRow(), L1 - 1);
    const codigos = ult >= L1 ? sh.getRange(L1, 9, ult - L1 + 1, 1).getValues().map((r) => String(r[0])) : [];
    const onde = {};
    codigos.forEach((c, i) => { if (c) onde[c] = L1 + i; });
    let proxima = ult + 1;
    const semNota = [];
    (b.itens || []).forEach((x) => {
      if (!x || !x.id) return;
      const lin = onde[x.id] || (onde[x.id] = proxima++);
      const p = String(x.data || "").split("-").map(Number);
      const data = p.length === 3 ? new Date(p[0], p[1] - 1, p[2]) : new Date();
      sh.getRange(lin, 1, 1, 6).setValues([[data, x.tipo, x.descricao, x.categoria || "", x.quem || "", Number(x.valor) || 0]]);
      sh.getRange(lin, 8, 1, 2).setValues([[x.situacao || "Ok", x.id]]);
      const celNota = sh.getRange(lin, 7);
      if (x.tipo === "Gasto") {
        if (!celNota.getFormula() && x.nota && x.nota.base64) {
          const ext = /pdf/.test(x.nota.tipo) ? ".pdf" : /png/.test(x.nota.tipo) ? ".png" : ".jpg";
          const nome = `${x.data} ${String(x.descricao).slice(0, 60)} R$ ${Math.abs(Number(x.valor)).toFixed(2).replace(".", ",")}${ext}`.replace(/[\\/:*?"<>|]/g, "-");
          const arq = pasta_().createFile(Utilities.newBlob(Utilities.base64Decode(x.nota.base64), x.nota.tipo, nome));
          celNota.setFormula(`=HYPERLINK("${arq.getUrl()}","ver nota")`);
        } else if (!celNota.getFormula()) {
          celNota.setValue("sem nota");
          semNota.push(x.id);
        }
      } else if (!celNota.getFormula()) celNota.setValue("");
      pinta_(sh, lin, x);
    });
    return saida_({ ok: true, semNota: semNota });
  } catch (er) {
    return saida_({ ok: false, erro: String(er && er.message || er) });
  } finally {
    trava.releaseLock();
  }
}

// Verde: entrou. Vermelho: saiu. Cinza: transferência. Riscado: apagado.
function pinta_(sh, lin, x) {
  const linha = sh.getRange(lin, 1, 1, 8);
  const entra = x.tipo === "Venda" || x.tipo === "Entrada";
  const sai = x.tipo === "Gasto" || x.tipo === "Devolução";
  const fundo = entra ? COR.fundoVerde : sai ? COR.fundoVermelho : COR.fundoCinza;
  const cor = entra ? COR.verde : sai ? COR.vermelho : COR.cinza;
  linha.setBackground(fundo).setFontColor(COR.choc).setFontLine(x.situacao === "Apagado" ? "line-through" : "none").setFontSize(10);
  sh.getRange(lin, 1).setNumberFormat("dd/mm/yyyy");
  sh.getRange(lin, 2).setFontColor(cor).setFontWeight("bold");
  sh.getRange(lin, 6).setNumberFormat(MOEDA).setFontColor(x.situacao === "Apagado" ? COR.cinza : cor).setFontWeight("bold");
  sh.getRange(lin, 7).setFontColor(x.tipo === "Gasto" && sh.getRange(lin, 7).getValue() === "sem nota" ? COR.vermelho : COR.choc);
  if (x.situacao === "Apagado") linha.setFontColor(COR.cinza);
}
