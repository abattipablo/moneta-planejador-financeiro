import assert from "node:assert/strict";
import test from "node:test";
import { buildPortfolio } from "../src/lib/investmentPortfolio.js";
import { buildConcentration, simulateContribution } from "../src/lib/portfolioPlanning.js";

function setup(quote) {
  return buildPortfolio({
    investments: [{ id: 1, ticker: "TEST3", type: "Ações" }],
    investmentOperations: [{
      investmentId: 1, operationType: "buy", operationDate: "2026-02-01",
      createdAt: "2026-02-01T12:00:00Z", quantity: 10, unitPrice: 10, fees: 0,
    }],
    investmentQuotes: quote === null ? {} : { TEST3: { price: quote } },
    fixedIncomeInvestments: [
      { category: "Tesouro Direto", name: "Tesouro Selic", amountInvested: 100, currentAmount: 100, issuer: "Tesouro Nacional", maturityDate: "2031-03-01" },
      { category: "Tesouro Direto", name: "Tesouro Selic", amountInvested: 100, currentAmount: null, issuer: "Tesouro Nacional", maturityDate: "2031-03-01" },
    ],
  });
}

test("agrupa aplicações do mesmo título e usa o custo para saldo desconhecido", () => {
  const { groups, summary } = setup(20);
  const { assets, classes } = buildConcentration(groups, summary);
  assert.equal(assets.length, 2);
  const treasury = assets.find((asset) => asset.label === "Tesouro Selic");
  assert.equal(treasury.estimated, true);
  assert.equal(treasury.value, 200);
  assert.equal(treasury.share, 0.5);
  assert.equal(classes.length, 2);
});

test("simula compra com taxa no preço médio e usa cotação na nova alocação, sem alterar a carteira", () => {
  const portfolio = setup(20);
  const before = structuredClone(portfolio);
  const result = simulateContribution({
    ...portfolio, position: portfolio.positions[0], targets: { stocks: 60 },
    quantity: 10, unitPrice: 15, fees: 10, budget: 200,
  });
  assert.equal(result.amount, 160);
  assert.equal(result.remaining, 40);
  assert.equal(result.averagePrice, 13);
  assert.equal(result.currentShare, 0.5);
  assert.equal(result.nextShare, 400 / 600);
  assert.equal(result.distribution.find((row) => row.key === "stocks").target, 0.6);
  assert.deepEqual(portfolio, before);
});

test("rejeita compra acima do orçamento e sinaliza quando usa o preço pago no lugar da cotação", () => {
  const portfolio = setup(null);
  const inputs = { ...portfolio, position: portfolio.positions[0], targets: {}, quantity: 1, unitPrice: 20 };
  assert.ok(simulateContribution({ ...inputs, budget: 19 }).error);
  const result = simulateContribution(inputs);
  assert.equal(result.estimated, true);
  assert.equal(result.usesPaidPrice, true);
  assert.equal(result.nextShare, 120 / 320);
});
