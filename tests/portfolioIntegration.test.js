import assert from "node:assert/strict";
import test from "node:test";
import { buildPortfolio } from "../src/lib/investmentPortfolio.js";
import { buildWealthTimeline, summarizePayments } from "../src/lib/portfolioHistory.js";
import { buildPortfolioReturns } from "../src/lib/portfolioReturns.js";

const today = "2026-04-03";
const investment = { id: "stock", ticker: "ACAO3", type: "Ações" };
const fixedIncome = { id: "bond", category: "Tesouro Direto", amountInvested: 100, currentAmount: 110 };
const operations = [
  { id: "buy", investmentId: "stock", operationDate: "2026-01-05", createdAt: "2026-01-05T12:00:00Z", operationType: "buy", quantity: 10, unitPrice: 10, fees: 10 },
  { id: "sell", investmentId: "stock", operationDate: "2026-02-05", createdAt: "2026-02-05T12:00:00Z", operationType: "sell", quantity: 4, unitPrice: 15, fees: 2 },
];

test("consolida custo e ganho das classes sem misturar resultado realizado e proventos", () => {
  const { positions, groups, summary } = buildPortfolio({
    investments: [investment], investmentOperations: operations,
    investmentQuotes: { ACAO3: { price: 13 } }, fixedIncomeInvestments: [fixedIncome],
  });
  assert.equal(positions[0].averagePrice, 11);
  assert.equal(positions[0].totalQuantity, 6);
  assert.equal(summary.cost, 166);
  assert.equal(summary.currentValue, 188);
  assert.equal(summary.openResult, 22);
  assert.equal(summary.realizedResult, 14);
  assert.equal(summary.count, 2);
  assert.equal(groups.reduce((sum, group) => sum + group.currentValue, 0), summary.currentValue);
  assert.deepEqual(groups.map(({ key }) => key), ["stocks", "treasury"]);

  const payments = summarizePayments([
    { paymentDate: "2026-03-25", status: "received", amount: 10.01 },
    { paymentDate: "2026-03-25", status: "received", amount: 5.02 },
    { paymentDate: "2026-04-10", status: "announced", amount: 20 },
  ], today);
  assert.equal(payments.allTotal, 15.03);
  assert.equal(payments.announcedTotal, 20);
  assert.equal(summary.openResult + summary.realizedResult, 36);
});

test("patrimônio e retorno descontam fluxos externos, sem somar novamente provento mantido no caixa", () => {
  const snapshots = [
    { date: "2025-12-31", amount: 1000 },
    { date: "2026-01-31", amount: 1515.03 }, // Aporte de 500 e 15,03 de proventos no caixa.
    { date: "2026-02-28", amount: 1415.03 }, // Retirada de 100, sem ganho no mês.
  ];
  const flows = [
    { date: "2025-12-31", type: "deposit", amount: 1000 },
    { date: "2026-01-31", type: "deposit", amount: 500 },
    { date: "2026-02-28", type: "withdrawal", amount: 100 },
  ];
  const { points } = buildWealthTimeline(snapshots, flows);
  assert.deepEqual(points.at(-1), { date: "2026-02-28", amount: 1415.03, netFlows: 400, growth: 15.03 });
  const returns = buildPortfolioReturns(snapshots, flows, "2026-03-03");
  assert.ok(Math.abs(returns.cumulative - 15.03 / 1000) < 1e-12);
  assert.ok(Math.abs(returns.month) < 1e-12);
});

test("posição sem cotação e mês sem saldo permanecem indisponíveis na métrica correspondente", () => {
  const { summary } = buildPortfolio({
    investments: [investment], investmentOperations: operations,
    investmentQuotes: {}, fixedIncomeInvestments: [fixedIncome],
  });
  assert.equal(summary.hasMissingValues, true);
  assert.equal(summary.currentValue, 176);
  assert.equal(summary.openResult, 10);
  assert.equal(summary.realizedResult, 14);

  const snapshots = [{ date: "2025-12-31", amount: 1000 }, { date: "2026-02-28", amount: 1130 }];
  const flows = [{ date: "2026-01-31", type: "deposit", amount: 100 }];
  assert.deepEqual(buildWealthTimeline(snapshots, flows).points.at(-1), {
    date: "2026-02-28", amount: 1130, netFlows: 100, growth: 30,
  });
  const returns = buildPortfolioReturns(snapshots, flows, "2026-03-03");
  assert.equal(returns.month, null);
  assert.equal(returns.cumulative, null);
  assert.deepEqual(returns.missingDates, ["2026-01-31"]);
});
