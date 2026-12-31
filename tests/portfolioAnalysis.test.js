import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import test from "node:test";
import { checkCompany, countChecks, getAssetReturns, getRisk, groupByProfile } from "../src/lib/portfolioAnalysis.js";
import { buildAverageHistory, getMilestones, setMilestones, splitMilestones } from "../src/lib/portfolioMilestones.js";
import { getProfiles } from "../supabase/functions/market-data/sources.ts";

const today = "2026-12-20";
const received = (paymentDate, amount) => ({ paymentDate, amount, status: "received" });

test("a meta de proventos usa a média dos últimos 12 meses", () => {
  const history = buildAverageHistory([received("2025-11-10", 120), received("2026-01-10", 60), received("2026-12-28", 999), { ...received("2026-12-01", 50), status: "announced" }], today);
  assert.deepEqual(history[0], { month: "2025-11", value: 10 });
  assert.equal(history.find((item) => item.month === "2026-10").value, 15);
  // Em novembro o provento de um ano antes sai da janela.
  assert.equal(history.find((item) => item.month === "2026-11").value, 5);
  assert.equal(history.at(-1).month, "2026-12");
  assert.deepEqual(buildAverageHistory([], today), []);
});

test("a meta batida fica concluída e a próxima continua", () => {
  const goals = { income: 50, milestones: { income: [10, 100] } };
  assert.deepEqual(getMilestones(goals, "income"), [10, 50, 100]);
  assert.deepEqual(splitMilestones([10, 50, 100], [{ month: "2026-01", value: 12 }, { month: "2026-02", value: 9 }], 55, today), {
    active: [100], done: [{ target: 10, month: "2026-01" }, { target: 50, month: "2026-12" }],
  });
  const next = setMilestones(goals, "income", [100]);
  assert.deepEqual(getMilestones(next, "income"), [100]);
  assert.deepEqual(getMilestones({}, "wealth"), []);
});

test("setores somam o total do tipo e quem não tem dado fica separado", () => {
  const groups = groupByProfile([{ ticker: "AAAA3", value: 60 }, { ticker: "BBBB3", value: 20 }, { ticker: "CCCC3", value: 20 }], { AAAA3: { sector: "Bancos" }, BBBB3: { sector: "Bancos" } }, "sector");
  assert.deepEqual(groups.map(({ label, value, share, tickers }) => [label, value, share, tickers.length]), [["Bancos", 80, 0.8, 2], ["Sem informação", 20, 0.2, 1]]);
});

test("o risco separa renda fixa e variável", () => {
  const groups = [{ key: "stocks", currentValue: 38 }, { key: "treasury", currentValue: 62 }];
  assert.deepEqual(getRisk(groups, { currentValue: 100 }), { variable: 0.38, label: "Moderada" });
  assert.equal(getRisk([], { currentValue: 0 }), null);
});

test("a qualidade da empresa ignora o que não tem número", () => {
  const years = [{ year: 2024, profit: 10 }, { year: 2025, profit: 20 }];
  assert.equal(checkCompany("AAAA3", { years, trailingProfit: 20, equity: 100 }).passed, true);
  assert.equal(checkCompany("AAAA3", { years: years.map((row) => ({ ...row, profit: -row.profit })), trailingProfit: -20, equity: 100 }).passed, false);
  assert.equal(checkCompany("AAAA3", undefined).passed, null);
  assert.deepEqual(countChecks([{ passed: true }, { passed: false }, { passed: null }]), { passed: 1, total: 2 });
});

test("o retorno de cada ativo respeita o período", () => {
  const operation = { operationType: "buy", operationDate: "2026-10-01", quantity: 1, unitPrice: 100, createdAt: "" };
  const position = { ticker: "AAAA3", totalQuantity: 1, currentPrice: 121, assetOperations: [operation] };
  const input = { positions: [position], fixedIncomeInvestments: [], assets: { AAAA3: { months: { "2026-10": 100, "2026-11": 110 } } }, payments: [], today };
  assert.equal(getAssetReturns({ ...input, range: "all" })[0].value.toFixed(4), "0.2100");
  assert.equal(getAssetReturns({ ...input, range: "1" })[0].value.toFixed(4), "0.1000");
  assert.deepEqual(getAssetReturns({ ...input, assets: {}, range: "1" }), []);
});

test("Fundamentus: setor da ação, segmento do FII e falhas de fora", async () => {
  const page = (rows) => new Response(Buffer.from(rows.map(([label, value]) => `<td class="label"><span>?</span><span>${label}</span></td><td><a>${value}</a></td>`).join(""), "latin1"));
  const http = async (url) => url.includes("AAAA3") ? page([["Setor", "Mineração"], ["Subsetor", "Minerais"]]) : url.includes("BBBB11") ? page([["Segmento", "Logística"]]) : new Response("", { status: 500 });
  const assets = [["AAAA3", "Ações"], ["BBBB11", "Fundos imobiliários"], ["CCCC3", "Ações"], ["BTC", "Criptomoedas"]].map(([ticker, type]) => ({ ticker, type }));
  assert.deepEqual(await getProfiles(http, assets), [
    { ticker: "AAAA3", sector: "Mineração", segment: "Minerais" }, { ticker: "BBBB11", sector: null, segment: "Logística" },
  ]);
});
