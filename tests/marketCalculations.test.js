import assert from "node:assert/strict";
import test from "node:test";
import { buildDividends, projectYearlyIncome } from "../src/lib/dividendForecast.js";
import { estimateFixedIncome } from "../src/lib/fixedIncomeValue.js";
import { buildPortfolio } from "../src/lib/investmentPortfolio.js";
import { buildPerformance, getAssetResult } from "../src/lib/portfolioPerformance.js";

const today = "2026-12-23";
const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-9, `${value} != ${expected}`);
const operation = (investmentId, operationDate, quantity, unitPrice, operationType = "buy") => ({
  investmentId, operationDate, quantity, unitPrice, operationType, fees: 0, createdAt: `${operationDate}T12:00:00Z`,
});
const event = (comDate, amount, extra = {}) => ({ comDate, exDate: null, payDate: null, amount, kind: "", ...extra });
const investments = [{ id: "h", ticker: "HGLG11", type: "Fundos imobiliários" }, { id: "p", ticker: "PETR4", type: "Ações" }];

function dividends(list, { operations = [operation("h", "2026-08-03", 10, 150)], payments = [], ticker = "HGLG11" } = {}) {
  return buildDividends({ investments, operations, assets: { [ticker]: { dividends: list } }, payments, today })
    .map((item) => [item.source, item.paymentDate, item.amount, item.status]);
}

test("provento usa a quantidade da data-com, inclusive quando ela é o dia da compra", () => {
  const operations = [operation("h", "2026-08-31", 10, 150), operation("h", "2026-09-01", 5, 150), operation("h", "2026-10-02", 15, 160, "sell")];
  const list = [event("2026-07-31", 1, { payDate: "2026-08-14" }), event("2026-08-31", 1.1, { payDate: "2026-09-14" }),
    event("2026-09-30", 1.2, { payDate: "2026-10-14" }), event("2026-10-30", 1.2, { payDate: "2026-11-14" })];
  assert.deepEqual(dividends(list, { operations }), [["market", "2026-10-14", 18, "received"], ["market", "2026-09-14", 11, "received"]]);
});

test("separa o que falta receber e desconta o imposto do JCP pela data do pagamento", () => {
  const list = [event("2025-12-10", 1, { payDate: "2025-12-20", kind: "JCP" }), event("2026-12-21", 1, { payDate: "2027-03-22", kind: "JCP" }),
    event("2026-12-21", 0.5, { payDate: "2027-03-22", kind: "Dividendo" })];
  assert.deepEqual(dividends(list, { ticker: "PETR4", operations: [operation("p", "2025-01-05", 100, 30)] }),
    [["market", "2027-03-22", 132.5, "announced"], ["market", "2025-12-20", 85, "received"]]);
});

test("pagamento que veio do banco substitui o calculado sem somar duas vezes", () => {
  const saved = (paymentDate, amount, assetLabel = "HGLG11") => ({ id: paymentDate + amount, assetLabel, paymentDate, amount, status: "received" });
  // Mensal sem data de pagamento na fonte: aprende os 14 dias com o que já caiu.
  const monthly = [event("2026-09-30", 1.1), event("2026-10-30", 1.1), event("2026-11-30", 1.1)];
  assert.deepEqual(dividends(monthly, { payments: [saved("2026-10-14", 11), saved("2026-11-13", 11)] }), [
    ["market", "2026-12-14", 11, "received"], ["saved", "2026-11-13", 11, "received"], ["saved", "2026-10-14", 11, "received"],
  ]);
  const operations = [operation("p", "2025-01-05", 100, 30)];
  // Ação que paga meses depois é reconhecida pelo valor; JCP e dividendo do mesmo dia viram um recebimento.
  assert.deepEqual(dividends([event("2026-04-22", 1)], { ticker: "PETR4", operations, payments: [saved("2026-08-20", 85, "PETR4")] }),
    [["saved", "2026-08-20", 85, "received"]]);
  const sameDay = [event("2026-08-11", 1, { payDate: "2026-11-20", kind: "JCP" }), event("2026-08-11", 0.2, { payDate: "2026-11-20", kind: "Dividendo" })];
  assert.deepEqual(dividends(sameDay, { ticker: "PETR4", operations, payments: [saved("2026-11-20", 82.5, "PETR4"), saved("2026-11-20", 20, "PETR4")] })
    .map((item) => item[0]), ["saved", "saved"]);
});

test("projeta a renda do próximo ano com a quantidade de hoje", () => {
  const assets = { HGLG11: { dividends: [event("2025-12-01", 9), event("2026-06-30", 1), event("2026-11-30", 1.2), event("2027-01-30", 9)] } };
  assert.equal(projectYearlyIncome({ positions: [{ ticker: "HGLG11", totalQuantity: 10 }, { ticker: "XX", totalQuantity: 0 }], assets, today }), 22);
});

test("calcula a renda fixa pelo índice, já sem imposto", () => {
  const item = { category: "CDB", indexer: "Prefixado", annualRate: 10, amountInvested: 1000, purchaseDate: "2025-12-23", maturityDate: null };
  assert.equal(estimateFixedIncome(item, {}, today), 1082.5);
  assert.equal(estimateFixedIncome({ ...item, category: "LCI/LCA" }, {}, today), 1100);
  assert.equal(estimateFixedIncome({ ...item, category: "LCI/LCA", maturityDate: "2025-12-23" }, {}, today), 1000);
  const cdi = [["2025-12-22", 5], ["2025-12-23", 0.05], ["2026-06-01", 0.05], ["2026-12-23", 5]];
  assert.equal(estimateFixedIncome({ ...item, category: "LCI/LCA", indexer: "CDI", annualRate: 0, indexPercent: 120 }, { cdi }, today), 1001.2);
  const ipca = [["2025-12-01", 0], ["2026-01-01", 1]];
  assert.ok(Math.abs(estimateFixedIncome({ ...item, category: "LCI/LCA", indexer: "IPCA", annualRate: 0, maturityDate: "2026-02-01" }, { ipca }, today) - 1010) < 0.5);
  const bond = { ...item, name: "Tesouro Selic 2029", category: "Tesouro Direto", indexer: "Selic", maturityDate: "2029-03-01" };
  const treasury = [{ title: "Tesouro Selic", maturity: "2029-03-01", date: "2025-12-23", buy: 100, now: 120 }];
  assert.equal(estimateFixedIncome(bond, { treasury }, today), 1165);
  assert.equal(estimateFixedIncome(bond, { treasury: [] }, today), null);
  assert.equal(estimateFixedIncome({ ...item, indexer: "Outro" }, { cdi, ipca }, today), null);
});

test("rentabilidade não confunde aporte com ganho e inclui proventos", () => {
  const investmentOperations = [operation("h", "2026-10-01", 10, 100), operation("h", "2026-11-30", 90, 110)];
  const { positions } = buildPortfolio({
    investments, investmentOperations, investmentQuotes: { HGLG11: { price: 110 } }, fixedIncomeInvestments: [],
  });
  const assets = { HGLG11: { months: { "2026-10": 110, "2026-11": 110, "2026-12": 1 } } };
  const payments = [{ assetLabel: "HGLG11", paymentDate: "2026-12-14", amount: 1100, status: "received" },
    { assetLabel: "HGLG11", paymentDate: "2027-01-14", amount: 9999, status: "announced" }];
  const result = buildPerformance({ positions, fixedIncomeInvestments: [], assets, payments, today });
  assert.deepEqual(result.months.map((item) => [item.month, Math.round(item.value), Math.round(item.applied)]), [
    ["2026-10", 1100, 1000], ["2026-11", 11000, 10900], ["2026-12", 11000, 10900],
  ]);
  near(result.months[0].monthly, 0.1);
  near(result.months[1].monthly, 0);
  near(result.months[2].monthly, 0.1);
  near(result.total, 0.21);
  assert.equal(result.trailing, null);
  assert.equal(result.rows[0].end, "2026-11-30");
  const asset = getAssetResult(positions[0], payments, today);
  near(asset.profit, 1200);
  near(asset.profitability, 1200 / 10900);
});

test("venda total e renda fixa entram no histórico sem criar ganho falso", () => {
  const investmentOperations = [operation("p", "2026-10-01", 10, 30), operation("p", "2026-11-16", 10, 33, "sell")];
  const { positions } = buildPortfolio({ investments, investmentOperations, investmentQuotes: {}, fixedIncomeInvestments: [] });
  const fixedIncomeInvestments = [{ purchaseDate: "2026-10-01", amountInvested: 700, currentAmount: 700 }];
  const result = buildPerformance({ positions, fixedIncomeInvestments, assets: { PETR4: { months: { "2026-10": 30, "2026-11": 50 } } }, payments: [], today });
  assert.deepEqual(result.months.map((item) => Math.round(item.value)), [1000, 700, 700]);
  assert.ok(result.months[1].monthly > 0.03 && result.months[1].monthly < 0.04);
  near(result.months[2].monthly, 0);
  assert.deepEqual(buildPerformance({ positions: [], fixedIncomeInvestments: [], payments: [], today }).months, []);
});
