import assert from "node:assert/strict";
import test from "node:test";
import { planB3Import, readB3Sheets, readNumber, resolveB3Import } from "../src/lib/b3Import.js";

const today = "2026-12-23";
const tradeHeader = ["Data do Negócio", "Tipo de Movimentação", "Mercado", "Prazo/Vencimento", "Instituição", "Código de Negociação", "Quantidade", "Preço", "Valor"];
const trade = (date, side, ticker, quantity, price, market = "Mercado à Vista") => [date, side, market, "-", "CORRETORA", ticker, quantity, price, quantity * price];
const movementHeader = ["Entrada/Saída", "Data", "Movimentação", "Produto", "Instituição", "Quantidade", "Preço unitário", "Valor da Operação"];
const empty = { investments: [], investmentOperations: [], fixedIncomeInvestments: [], payments: [] };
const none = { prices: {}, types: {}, bonds: {} };
const trades = (...rows) => readB3Sheets([{ sheet: "Negociação", data: [tradeHeader, ...rows] }], today);

test("junta execuções do dia, reconhece o fracionário e ordena compra antes de venda", () => {
  const file = trades(
    trade("10/03/2026", "Venda", "PETR4", 5, 40), trade("10/03/2026", "Compra", "PETR4F", 5, 30, "Mercado Fracionário"),
    trade("10/03/2026", "Compra", "PETR4", 15, 34), trade("11/03/2026", "Compra", "PETRC350", 100, 1, "Opção de Compra"),
    trade("12/03/2026", "Compra", "LFTB11", 1, 100, "Renda Fixa"), trade("12/03/2026", "Compra", "MXRF11", 10, 10),
  );
  const plan = planB3Import(file, empty, today);
  assert.deepEqual(plan.operations.map((item) => [item.ticker, item.operationType, item.quantity, item.unitPrice, item.type]), [
    ["PETR4", "buy", 20, 33, "Ações"], ["PETR4", "sell", 5, 40, "Ações"],
    ["LFTB11", "buy", 1, 100, "ETFs"], ["MXRF11", "buy", 10, 10, "Fundos imobiliários"],
  ]);
  assert.equal(file.skipped, 1);
  assert.equal(plan.openings.length, 0);
});

test("importar de novo não repete, nem o que foi digitado com data próxima", () => {
  const file = trades(trade("10/03/2026", "Compra", "PETR4", 20, 33), trade("20/03/2026", "Compra", "PETR4", 7, 33));
  const state = { ...empty, investments: [{ id: "i", ticker: "PETR4", name: "Petrobras", type: "Ações" }],
    investmentOperations: [{ investmentId: "i", operationDate: "2026-03-12", operationType: "buy", quantity: 20 }] };
  const plan = planB3Import(file, state, today);
  assert.equal(plan.repeated, 1);
  assert.deepEqual(plan.operations.map((item) => [item.date, item.quantity, item.name, item.isNew]), [["2026-03-20", 7, "Petrobras", false]]);
});

test("venda descoberta e posição antiga pedem preço médio antes de entrar", () => {
  const file = readB3Sheets([
    { sheet: "Negociação", data: [tradeHeader, trade("10/03/2026", "Venda", "VALE3", 30, 60)] },
    { sheet: "Acoes", data: [["Produto", "Código de Negociação", "Quantidade", "Preço de Fechamento"], ["VALE3 - VALE S.A.", "VALE3", 70, 61.5], ["ITSA4 - ITAUSA", "ITSA4", 10, 11], [null, null, null, null]] },
  ], today);
  const plan = planB3Import(file, empty, today);
  assert.deepEqual(plan.openings.map((item) => [item.ticker, item.quantity, item.date, item.isRequired, item.currentPrice]), [
    ["VALE3", 100, "2026-03-09", true, 61.5], ["ITSA4", 10, today, false, 11],
  ]);
  const { openings, ...unanswered } = resolveB3Import(plan, none);
  assert.equal(openings.length, 2);
  assert.deepEqual(unanswered, { operations: [], fixedIncome: [], blocked: ["VALE3"], typeChanges: [], unpricedAssets: ["ITSA4"], rewrites: [] });
  const { operations } = resolveB3Import(plan, { ...none, prices: { VALE3: "50" } });
  assert.deepEqual(operations.map((item) => [item.operationType, item.quantity, item.unitPrice]), [["buy", 100, 50], ["sell", 30, 60]]);
});

test("troca as cotas sem data pelas compras reais, sem mudar a quantidade", () => {
  const state = (...rows) => ({ ...empty, investments: [{ id: "k", ticker: "HGLG11", name: "HGLG11", type: "Fundos imobiliários" }],
    investmentOperations: rows.map(([id, operationDate, quantity, unitPrice, operationType = "buy"]) => ({ id, investmentId: "k", operationDate, quantity, unitPrice, operationType })) });
  const opening = state(["abertura", "2026-08-09", 120, 9], ["banco", "2026-08-10", 54, 8]);
  const total = (plan) => [...plan.operations, ...plan.rewrites.flatMap((item) => item.remaining ?? [])].reduce((sum, item) => sum + item.quantity, 54);
  const real = [trade("10/01/2026", "Compra", "HGLG11", 50, 9), trade("10/03/2026", "Compra", "HGLG11", 70, 8.5), trade("10/08/2026", "Compra", "HGLG11", 54, 8)];
  const full = planB3Import(trades(...real), opening, today);
  assert.deepEqual(full.rewrites, [{ id: "abertura", ticker: "HGLG11", quantity: 120, count: 2, remaining: null, isEstimated: false }]);
  assert.deepEqual(full.operations.map((item) => [item.date, item.quantity, item.unitPrice]), [["2026-01-10", 50, 9], ["2026-03-10", 70, 8.5]]);
  assert.deepEqual([full.repeated, full.openings.length, total(full)], [1, 0, 174]);

  // Com a posição junto, a quantidade que já batia continua batendo.
  const position = { sheet: "Fundo", data: [["Produto", "Código de Negociação", "Quantidade", "Preço de Fechamento"], ["HGLG11 - CSHG LOG", "HGLG11", 174, 8.4]] };
  const withPosition = planB3Import(readB3Sheets([{ sheet: "Negociação", data: [tradeHeader, ...real] }, position], today), opening, today);
  assert.deepEqual([withPosition.rewrites.length, withPosition.operations.length, withPosition.openings.length, withPosition.surplus.length], [1, 2, 0, 0]);

  const partial = planB3Import(trades(real[0], real[2]), opening, today);
  assert.deepEqual([partial.rewrites[0].remaining.quantity, partial.rewrites[0].remaining.unitPrice, partial.rewrites[0].remaining.date], [70, 9, "2026-01-09"]);
  assert.equal(total(partial), 174);

  // Compra nova depois da abertura soma; e repetir a importação não muda mais nada.
  const later = planB3Import(trades(trade("20/12/2026", "Compra", "HGLG11", 10, 8)), opening, today);
  assert.deepEqual([later.rewrites.length, later.operations.length], [0, 1]);
  const again = planB3Import(trades(...real), state(["a", "2026-01-10", 50, 9], ["b", "2026-03-10", 70, 8.5], ["banco", "2026-08-10", 54, 8]), today);
  assert.deepEqual([again.rewrites.length, again.operations.length, again.repeated], [0, 0, 3]);
});

test("traz proventos pagos uma vez e avisa dos eventos", () => {
  const file = readB3Sheets([{ sheet: "Movimentação", data: [movementHeader,
    ["Credito", "15/05/2026", "Dividendo", "PETR4 - PETROBRAS", "X", 10, 0.5, 5], ["Credito", "15/05/2026", "Dividendo", "PETR4 - PETROBRAS", "Y", 10, 0.5, 5],
    ["Credito", "16/05/2026", "Rendimento", "MXRF11 - FII MAXI", "X", 10, 0.1, "R$ 1.001,10"],
    ["Credito", "17/05/2026", "Juros Sobre Capital Próprio - Transferido", "ITSA4 - ITAUSA", "X", 10, 0.1, 1],
    ["Credito", "18/05/2026", "Desdobro", "WEGE3 - WEG", "X", 10, "-", "-"],
    ["Credito", "19/05/2026", "Transferência - Liquidação", "PETR4 - PETROBRAS", "X", 10, 30, 300],
  ] }], today);
  assert.equal(file.trades.length, 0);
  assert.deepEqual(file.events.map((item) => item.ticker), ["WEGE3"]);
  const existing = { assetLabel: "PETR4", paymentDate: "2026-05-15", amount: 5, status: "received" };
  assert.deepEqual(planB3Import(file, { ...empty, payments: [existing] }, today).payments.map((item) => [item.assetLabel, item.amount]), [["PETR4", 5], ["MXRF11", 1001.1]]);
});

test("lê Tesouro e CDB, e na segunda vez só atualiza o valor", () => {
  const sheets = [
    { sheet: "Tesouro Direto", data: [["Produto", "Instituição", "Indexador", "Vencimento", "Quantidade", "Valor Aplicado", "Valor bruto", "Valor líquido", "Valor Atualizado"],
      ["Tesouro IPCA+ 2035", "X", "IPCA", "15/05/2035", 0.5, 1000, 1200, 1150, 1200], [null, null, null, null, null, null, null, null, 1200]] },
    { sheet: "Renda Fixa", data: [["Produto", "Instituição", "Emissor", "Indexador", "Data de Emissão", "Vencimento", "Quantidade", "Valor Atualizado MTM", "Valor Atualizado CURVA"],
      ["CDB - CDB123 - BANCO Y", "X", "BANCO Y", "DI", "02/01/2026", "02/01/2028", 1000, "-", 1080.5]] },
  ];
  const plan = planB3Import(readB3Sheets(sheets, today), empty, today);
  assert.deepEqual(plan.fixedIncome.map((item) => [item.category, item.indexer, item.amountInvested, item.currentAmount, item.purchaseDate]), [
    ["Tesouro Direto", "IPCA", 1000, 1150, today], ["CDB", "CDI", null, 1080.5, "2026-01-02"],
  ]);
  assert.equal(resolveB3Import(plan, none).fixedIncome.length, 1);
  const saved = plan.fixedIncome.map((item, index) => ({ ...item, id: String(index), currentAmount: index ? 1000 : item.currentAmount }));
  assert.deepEqual(planB3Import(readB3Sheets(sheets, today), { ...empty, fixedIncomeInvestments: saved }, today).fixedIncome.map((item) => item.existingId), ["1"]);
});

test("entende números em texto e recusa planilha desconhecida", () => {
  assert.equal(readNumber("R$ 1.234,56"), 1234.56);
  assert.equal(readNumber("-"), null);
  assert.equal(readB3Sheets([{ sheet: "x", data: [["a", "b"]] }], today).kinds.size, 0);
});

test("lê o resumo da Negociação, com números na planilha e código antigo", () => {
  const header = ["Código de Negociação", "Período (Inicial)", "Período (Final)", "Instituição", "Quantidade (Compra)", "Quantidade (Venda)", "Quantidade (Líquida)", "Preço Médio (Compra)", "Preço Médio (Venda)"];
  const rows = [["HGLG11", "25/04/2025", "-", "XP", 120, 0, 120, 9.5, 0], ["HGLG11", "09/12/2026", "18/12/2026", "XP", 54, 0, 54, 9.1, 0],
    ["RVBI11", "03/07/2025", "-", "XP", 12, 0, 12, 65, 0], ["PETR4F", "02/06/2025", "20/08/2025", "XP", 18, 18, 0, 10.68, 10.87], ["VALE3F", "02/06/2025", "-", "XP", 5, 0, 5, 50, 0]];
  const file = readB3Sheets([{ sheet: "Negociação - Resumo", data: [header, ...rows] }, { sheet: "Negociação - Resumo", data: [header, rows[0]] }], today);
  assert.deepEqual([[...file.kinds], file.summary.length], [["summary"], 6]);
  const investments = [["k", "HGLG11"], ["p", "PSEC11"]].map(([id, ticker]) => ({ id, ticker, name: ticker, type: "Fundos imobiliários" }));
  const operation = (id, investmentId, operationDate, quantity, unitPrice) => ({ id, investmentId, operationDate, quantity, unitPrice, operationType: "buy" });
  const state = { ...empty, investments, investmentOperations: [operation("a", "k", "2026-12-08", 120, 9.5), operation("b", "k", "2026-12-09", 54, 9.1), operation("c", "p", today, 12, 65)] };
  const plan = planB3Import(file, state, today);
  assert.deepEqual(plan.rewrites.map((item) => [item.id, item.count, item.remaining]), [["a", 1, null], ["c", 1, null]]);
  assert.deepEqual(plan.operations.map((item) => [item.ticker, item.date, item.operationType, item.quantity]), [
    ["HGLG11", "2025-04-25", "buy", 120], ["PSEC11", "2025-07-03", "buy", 12], ["PETR4", "2025-07-11", "buy", 18], ["PETR4", "2025-08-20", "sell", 18]]);
  assert.deepEqual([plan.leftOut, plan.openings.length], [["VALE3"], 0]);
});
