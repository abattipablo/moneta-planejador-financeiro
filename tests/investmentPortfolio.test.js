import assert from "node:assert/strict";
import test from "node:test";
import { buildPortfolio, getAvailableQuantity } from "../src/lib/investmentPortfolio.js";

function operation(investmentId, operationType, operationDate, quantity, unitPrice, fees = 0) {
  return {
    investmentId, operationType, operationDate, quantity, unitPrice, fees,
    createdAt: `${operationDate}T12:00:00Z`,
  };
}

test("aplica custo médio e taxas, separa resultado realizado e não inclui encerrados na alocação", () => {
  const investmentOperations = [
    operation(1, "sell", "2026-03-01", 5, 30, 5),
    operation(1, "buy", "2026-02-01", 10, 20, 10),
    operation(1, "buy", "2026-01-01", 10, 10, 10),
    operation(2, "buy", "2026-01-01", 1, 10),
    operation(2, "sell", "2026-02-01", 1, 14),
  ];
  const { positions, groups, summary } = buildPortfolio({
    investments: [
      { id: 1, ticker: "TEST3", type: "Ações" },
      { id: 2, ticker: "ENCERRADO", type: "Outros" },
    ],
    investmentOperations,
    investmentQuotes: { TEST3: { price: 20 } },
    fixedIncomeInvestments: [
      { category: "Tesouro Direto", amountInvested: 200, currentAmount: null },
      { category: "CDB", amountInvested: 100, currentAmount: 0 },
    ],
  });

  assert.equal(positions[0].averagePrice, 16);
  assert.equal(positions[0].positionCost, 240);
  assert.equal(positions[0].realizedResult, 65);
  assert.equal(getAvailableQuantity(positions[0], "2026-02-28"), 20);
  assert.equal(investmentOperations[0].operationType, "sell");
  assert.deepEqual(groups.map(({ key, count, openResult, realizedResult }) => [key, count, openResult, realizedResult]), [
    ["stocks", 1, 60, 65],
    ["fixed-income", 1, -100, 0],
    ["treasury", 1, null, 0],
    ["other", 0, 0, 4],
  ]);
  assert.deepEqual(summary, {
    cost: 540, currentValue: 500, hasMissingValues: true, openResult: -40, realizedResult: 69, count: 3,
  });
});

test("não transforma cotação ausente em perda ou resultado zero", () => {
  const { positions, summary } = buildPortfolio({
    investments: [{ id: 1, ticker: "TEST3", type: "Ações" }],
    investmentOperations: [operation(1, "buy", "2026-01-01", 2, 20)],
    investmentQuotes: { TEST3: { price: 0 } },
    fixedIncomeInvestments: [],
  });
  assert.equal(positions[0].currentPrice, null);
  assert.deepEqual(summary, {
    cost: 40, currentValue: 40, hasMissingValues: true, openResult: null, realizedResult: 0, count: 1,
  });
});

test("fechamento de posição fracionária não deixa quantidade residual", () => {
  const { positions, groups, summary } = buildPortfolio({
    investments: [{ id: 1, ticker: "TEST11", type: "ETFs" }],
    investmentOperations: [
      operation(1, "buy", "2026-01-01", 0.1, 10),
      operation(1, "buy", "2026-01-02", 0.2, 10),
      operation(1, "sell", "2026-01-03", 0.3, 20),
    ],
    investmentQuotes: {},
    fixedIncomeInvestments: [],
  });
  assert.equal(positions[0].totalQuantity, 0);
  assert.equal(getAvailableQuantity(positions[0], "2026-01-03"), 0);
  assert.equal(groups[0].count, 0);
  assert.equal(summary.cost, 0);
  assert.equal(summary.realizedResult, 3);
});
