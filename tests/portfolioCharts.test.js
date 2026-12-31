import assert from "node:assert/strict";
import test from "node:test";
import { buildComparison, buildIncomeBars, buildSlices, filterByClass, getTicks } from "../src/lib/portfolioCharts.js";

const today = "2026-12-20";

test("o eixo cobre do menor ao maior valor com marcas redondas", () => {
  assert.deepEqual(getTicks(0, 93000), [0, 25000, 50000, 75000, 100000]);
  assert.deepEqual(getTicks(-0.03, 0.12), [-0.05, 0, 0.05, 0.1, 0.15]);
  assert.ok(getTicks(0, 0).length > 1);
});

test("os proventos preenchem meses vazios e separam o que falta receber", () => {
  const payments = [
    { paymentDate: "2026-10-05", status: "received", amount: 10.1 },
    { paymentDate: "2026-10-20", status: "received", amount: 5.2 },
    { paymentDate: "2027-01-15", status: "announced", amount: 7 },
    { paymentDate: "2026-12-28", status: "received", amount: 99 },
    { paymentDate: "2025-06-01", status: "received", amount: 3 },
  ];
  const bars = buildIncomeBars(payments, today);
  assert.equal(bars[0].key, "2026-01");
  assert.equal(bars.at(-1).key, "2027-01");
  assert.equal(bars.length, 13);
  assert.equal(bars.find((bar) => bar.key === "2026-10").received, 15.3);
  assert.equal(bars.find((bar) => bar.key === "2026-12").received, 0);
  assert.equal(bars.at(-1).announced, 7);
  assert.deepEqual(buildIncomeBars(payments, today, { mode: "year", range: "all" }).map((bar) => [bar.key, bar.received]), [["2025", 3], ["2026", 15.3], ["2027", 0]]);
  assert.deepEqual(buildIncomeBars([], today), []);
});

test("a comparação sai de zero e para onde falta a referência", () => {
  const rows = [{ end: "2026-11-30", monthly: 0.1 }, { end: "2026-10-31", monthly: null }, { end: "2026-09-30", monthly: 0.5 }];
  const { labels, lines } = buildComparison(rows, { cdi: { "2026-10": 0.01, "2026-11": 0.01 }, ipca: { "2026-10": 0.02 } }, ["cdi", "ipca"], 2);
  assert.deepEqual(labels, ["2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(lines.portfolio.map((value) => Number(value.toFixed(4))), [0, 0, 0.1]);
  assert.equal(Number(lines.cdi[2].toFixed(4)), 0.0201);
  assert.equal(lines.ipca[2], null);
  assert.deepEqual(buildComparison([], null, ["cdi"], 12), { labels: [], lines: {} });
});

test("os ativos menores viram uma fatia só, sem perder valor", () => {
  const items = Array.from({ length: 10 }, (_, index) => ({ key: String(index), label: String(index), value: index, share: index / 45 }));
  const slices = buildSlices(items, 3);
  assert.deepEqual(slices.map((slice) => slice.value), [9, 8, 7, 21]);
  assert.equal(slices.at(-1).label, "Outros 6 ativos");
});

test("o recorte por classe inclui posições encerradas e a renda fixa do grupo", () => {
  const input = {
    groups: [{ key: "treasury", fixedIncomeInvestments: [{ name: "Tesouro Selic 2029" }] }],
    positions: [{ ticker: "ABCD3", type: "Ações", totalQuantity: 0 }, { ticker: "FIIX11", type: "Fundos imobiliários" }],
    fixedIncomeInvestments: [{ name: "Tesouro Selic 2029" }],
    payments: [{ assetLabel: "ABCD3" }, { assetLabel: "FIIX11" }, { assetLabel: "Tesouro Selic 2029" }],
  };
  assert.deepEqual(filterByClass({ ...input, classKey: "stocks" }).positions.map((item) => item.ticker), ["ABCD3"]);
  assert.equal(filterByClass({ ...input, classKey: "stocks" }).payments.length, 1);
  assert.equal(filterByClass({ ...input, classKey: "treasury" }).payments[0].assetLabel, "Tesouro Selic 2029");
  assert.equal(filterByClass({ ...input, classKey: "all" }).positions, input.positions);
});
