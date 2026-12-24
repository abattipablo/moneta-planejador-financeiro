import assert from "node:assert/strict";
import test from "node:test";
import {
  compareFixedIncome, compareLoans, getFixedIncomeTax, getGrahamPrice, getHiddenRate, getMonthlyDeposit, getMonthsToTarget,
  getPresentValue, growSavings, sumYearlyDividends, toAnnualRate, toMonthlyRate,
} from "../src/lib/calculators.js";
import { fromDisplay, toDisplay } from "../src/lib/numberText.js";
import { allTools, formatMonths, getInitial, runTool } from "../src/lib/tools.js";

const near = (actual, expected, margin = 0.01) => assert.ok(Math.abs(actual - expected) <= margin, `${actual} ≠ ${expected}`);
const tool = (key) => allTools.find((item) => item.key === key);
const plain = (text) => text.replaceAll("\u00a0", " ");

test("o campo de número separa milhares e preserva o que está sendo digitado", () => {
  assert.deepEqual(["", "1250000.75", "1250.", "0.5", "-1500", "999"].map(toDisplay), ["", "1.250.000,75", "1.250,", "0,5", "-1.500", "999"]);
  const typed = (text, options) => fromDisplay(text, options);
  assert.deepEqual([typed("1.2500"), typed("1.250,"), typed("1.250."), typed("1.250,759"), typed(",5"), typed("007"), typed("abc")], ["12500", "1250.", "1250.", "1250.75", "0.5", "7", ""]);
  assert.deepEqual([typed("-12"), typed("-12", { allowNegative: true }), typed("12,5", { decimals: 0 })], ["12", "-12", "12"]);
  assert.deepEqual([typed("1250.75", { isPasted: true }), typed("R$ 1.250,75", { isPasted: true }), typed("1.250", { isPasted: true })], ["1250.75", "1250.75", "1250"]);
  let value = "";
  for (const key of "1250000,75") value = fromDisplay(toDisplay(value) + key);
  assert.equal(value, "1250000.75");
});

test("juros compostos, depósito mensal e tempo se confirmam entre si", () => {
  const simple = growSavings({ initial: 1000, monthly: 0, rate: 0.01, months: 12 });
  assert.deepEqual([simple.total, simple.applied, simple.interest, simple.years.length], [1126.83, 1000, 126.83, 1]);
  near(growSavings({ initial: 0, monthly: 100, rate: 0.01, months: 12 }).total, 1268.25);
  const deposit = getMonthlyDeposit({ target: 50000, initial: 5000, rate: 0.008, months: 36 });
  near(growSavings({ initial: 5000, monthly: deposit, rate: 0.008, months: 36 }).total, 50000);
  assert.equal(getMonthsToTarget({ target: 50000, initial: 5000, monthly: deposit, rate: 0.008 }), 36);
  assert.equal(getMonthlyDeposit({ target: 1200, initial: 0, rate: 0, months: 12 }), 100);
  assert.equal(getMonthlyDeposit({ target: 1000, initial: 2000, rate: 0.01, months: 12 }), 0);
  assert.equal(getMonthsToTarget({ target: 100, initial: 0, monthly: 0, rate: 0.01 }), null);
  near(toAnnualRate(1), 12.6825, 0.0001);
  near(toMonthlyRate(12.6825) * 100, 1, 0.0001);
});

test("imposto e comparação entre título tributado e isento", () => {
  assert.deepEqual([180, 181, 360, 361, 720, 721].map(getFixedIncomeTax), [0.225, 0.2, 0.2, 0.175, 0.175, 0.15]);
  const result = compareFixedIncome({ amount: 10000, months: 12, cdi: 15, taxedPercent: 100, exemptPercent: 100 });
  assert.deepEqual([result.taxedGross, result.taxedNet, result.exempt], [1500, 1237.5, 1500]);
  const tie = compareFixedIncome({ amount: 10000, months: 12, cdi: 15, taxedPercent: 100, exemptPercent: result.equivalent });
  near(tie.exempt, tie.taxedNet);
});

test("financiamento e compra parcelada", () => {
  const loan = compareLoans({ amount: 100000, rate: 0.01, months: 120, extra: 500 });
  near(loan.price.installment, 1434.71);
  assert.deepEqual([loan.sac.first, loan.sac.last, loan.sac.interest], [1833.33, 841.67, 60500]);
  assert.ok(loan.withExtra.months < 120 && loan.withExtra.interest < loan.price.interest);
  near(compareLoans({ amount: 100000, rate: 0.01, months: 120 }).withExtra.interest, loan.price.interest, 0.05);
  assert.equal(compareLoans({ amount: 1200, rate: 0, months: 12 }).price.installment, 100);
  near(getPresentValue({ installment: 100, count: 10, rate: 0.01, startsNow: false }), 947.13);
  near(getHiddenRate({ cash: 947.13, installment: 100, count: 10, startsNow: false }), 1, 0.001);
  assert.equal(getHiddenRate({ cash: 1000, installment: 100, count: 10, startsNow: false }), null);
  assert.equal(getHiddenRate({ cash: 100, installment: 100, count: 2, startsNow: true }), null);
});

test("preço justo de ação e de fundo imobiliário", () => {
  near(getGrahamPrice(4, 30), 51.96);
  assert.equal(getGrahamPrice(-1, 30), null);
  const dividends = [{ comDate: "2025-12-24", amount: 9 }, { comDate: "2025-12-25", amount: 1 }, { comDate: "2026-12-24", amount: 0.5 }, { comDate: "2026-12-28", amount: 7 }];
  assert.equal(sumYearlyDividends(dividends, "2026-12-24"), 1.5);
  const fund = runTool(tool("fii"), { price: "90", dividends: "10.8", wanted: "10", bookValue: "100" });
  assert.equal(plain(fund.value), "R$ 108,00");
  assert.deepEqual(fund.rows.map((row) => plain(row.value)), ["R$ 90,00", "12% ao ano", "0,9", "100"]);
  assert.equal(fund.rows[0].hint, "16,67% abaixo do calculado");
  assert.equal(runTool(tool("stock"), { wanted: "6", earnings: "-2", bookValue: "10" }).error, "A fórmula de Graham só funciona com lucro e patrimônio positivos.");
  assert.equal(plain(runTool(tool("stock"), { wanted: "6", dividends: "3" }).value), "R$ 50,00");
  assert.deepEqual(runTool(tool("stock"), { wanted: "6" }), { missing: [] });
});

test("todas as ferramentas aceitam os valores iniciais, vazios e zeros sem quebrar", () => {
  const context = { cdi: 14.9, monthlyExpense: 3200 };
  for (const item of allTools.filter((entry) => entry.fields)) {
    const initial = Object.fromEntries(item.fields.map((field) => [field.key, getInitial(field, context)]));
    for (const fill of [null, "", "0", "1", "250000"]) {
      const values = Object.fromEntries(item.fields.map((field) => [field.key, field.options || fill === null ? initial[field.key] : fill]));
      const result = runTool(item, values);
      assert.doesNotMatch(JSON.stringify(result), /NaN|Infinity|∞|undefined/, `${item.key} com ${fill}`);
      assert.ok(result.error || result.missing || (result.value && result.rows), item.key);
    }
  }
  assert.deepEqual([1, 12, 25, 0].map(formatMonths), ["1 mês", "1 ano", "2 anos e 1 mês", "0 meses"]);
});
