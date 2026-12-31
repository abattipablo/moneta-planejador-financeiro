import assert from "node:assert/strict";
import test from "node:test";
import { findAlerts } from "../src/lib/alerts.js";
import { defaultInvesting, getBudgetPlan, getGeneralBudgets, getPlannedInvestment, getHistoryMonths, getMonthBudgets, projectBudget, reviewBudgets, suggestBudgets } from "../src/lib/budgets.js";
import { getExportRange } from "../src/lib/exportData.js";
import { filterByPeriod } from "../src/lib/finance.js";
import { isSourceTaken, listGoalSources, projectGoal, resolveGoal } from "../src/lib/goalPlans.js";
import { findMenuItem, menuItems } from "../src/lib/menuItems.js";
import { planRetirement } from "../src/lib/retirement.js";

const spend = (date, value, category = "Supermercado") => ({ id: `${date}${category}${value}`, date, value, category, type: "expense" });
const near = (actual, expected, margin = 0.02) => assert.ok(Math.abs(actual - expected) <= margin, `${actual} não é ${expected}`);

test("últimos 30, 60 e 90 dias contam hoje e atravessam o ano", () => {
  const rows = ["2027-01-10", "2027-01-11", "2026-12-12", "2026-12-11", "2026-10-13", "2026-10-12"].map((date) => spend(date, 1));
  const dates = (days) => filterByPeriod(rows, `days:${days}`, "2027-01-10").map((item) => item.date);
  assert.deepEqual(dates(30), ["2027-01-10", "2026-12-12"]);
  assert.deepEqual(dates(90), ["2027-01-10", "2026-12-12", "2026-12-11", "2026-10-13"]);
  assert.deepEqual(getExportRange("30-days", "2027-01-10"), { start: "2026-12-12", end: "2027-01-10" });
});

test("sugere limites pela mediana e ignora mês incompleto e o que já tem limite", () => {
  const rows = [
    spend("2026-09-20", 5000), spend("2026-10-02", 400), spend("2026-11-03", 431), spend("2026-12-04", 2000),
    spend("2026-11-09", 900, "Viagem"), spend("2026-10-09", 50, "Lazer"), spend("2026-11-09", 52, "Lazer"), spend("2026-10-09", 70, "Outros"), spend("2026-11-09", 70, "Outros"),
    spend("2026-10-05", 99, "Saúde"), spend("2026-11-05", 99, "Saúde"),
  ];
  assert.deepEqual(getHistoryMonths(rows, "2027-01"), ["2026-12", "2026-11", "2026-10"]);
  const result = suggestBudgets({ transactions: rows, monthBudgets: [{ category: "Saúde" }], currentMonth: "2027-01" });
  assert.equal(result.months, 3);
  assert.deepEqual(result.suggestions.map((item) => [item.category, item.average, item.limitAmount]), [["Supermercado", 431, 440], ["Lazer", 50, 50]]);
  assert.deepEqual(suggestBudgets({ transactions: [], monthBudgets: [], currentMonth: "2027-01" }), { months: 0, income: 0, isReduced: false, suggestions: [] });
});

test("prevê o fechamento com o que costuma ser gasto no resto do mês", () => {
  const rows = [spend("2026-11-05", 100), spend("2026-11-25", 300), spend("2026-12-05", 100), spend("2026-12-20", 200), spend("2027-01-04", 150)];
  assert.equal(projectBudget({ category: "Supermercado", transactions: rows, today: "2027-01-10" }), 400);
  assert.equal(projectBudget({ category: "Supermercado", transactions: rows.slice(-1), today: "2027-01-10" }), null);
});

test("revisa o limite só quando o padrão se repete", () => {
  const months = ["2026-12", "2026-11", "2026-10", "2026-09", "2026-08", "2026-07"];
  // Valores do mês mais novo para o mais antigo. O limite de hoje é sempre 500.
  const review = (values, limited = months.slice(-6)) => reviewBudgets({
    currentMonth: "2027-01", budgets: ["2027-01", ...limited].map((month) => ({ category: "Supermercado", month: `${month}-01`, limitAmount: 500 })),
    transactions: [spend("2026-06-01", 1, "Outros"), ...values.map((value, index) => spend(`${months[index]}-10`, value))],
  }).map(({ limitAmount, months: count, over }) => [limitAmount, count, over]);
  assert.deepEqual(review([900, 450, 450, 450, 450, 450]), []);
  assert.deepEqual(review([610, 620, 630, 450, 450, 450]), [[620, 6, 3]]);
  assert.deepEqual(review([450, 700, 700, 700, 700, 450]), [[700, 6, 4]]);
  assert.deepEqual(review([510, 510, 510, 510, 510, 510]), []);
  assert.deepEqual(review([700, 700, 700, 700, 700, 700], months.slice(0, 2)), []);
  assert.deepEqual(review([200, 210, 300, 100, 100, 100]), [[300, 6, 0]]);
  assert.deepEqual(review([200, 400, 200, 200, 200, 200]), []);
  assert.deepEqual(review([0, 0, 0, 0, 0, 0]), []);
  // Estourou neste mês: não é hora de sugerir um limite menor.
  months.unshift("2027-01");
  assert.deepEqual(review([600, 200, 200, 200, 200, 200, 200]), []);
});

test("divide a renda entre limites, investimento planejado e sobra", () => {
  const transactions = ["2026-10", "2026-11", "2026-12"].map((month) => ({ ...spend(`${month}-05`, 5000, "Salário"), type: "income" }));
  assert.deepEqual(getBudgetPlan({ transactions, limits: [{ limitAmount: 3705 }], currentMonth: "2027-01", invested: 972 }), { income: 5000, invested: 972, limits: 3705, left: 323 });
});

test("o investimento planejado sobe todo ano", () => {
  assert.deepEqual([2025, 2026, 2027, 2028].map((year) => getPlannedInvestment(defaultInvesting, year)), [900, 900, 972, 1050]);
  assert.equal(getPlannedInvestment({ amount: 1000.5, raise: 0, year: 2027 }, 2027), 1000.5);
});

test("limites se repetem no mês novo, mas não voltam depois de apagados", () => {
  const budgets = [{ category: "Lazer", month: "2026-11-01", limitAmount: 50 }, { category: "Saúde", month: "2026-10-01", limitAmount: 10 }];
  const names = (...args) => getMonthBudgets(budgets, ...args).map((item) => item.category);
  assert.deepEqual(names("2027-01"), ["Lazer"]);
  assert.deepEqual(names("2027-01", "2027-01"), []);
  assert.deepEqual(names("2026-10", "2027-01"), ["Saúde"]);
  assert.deepEqual(names("2026-09"), []);
  const alerts = (budgetMonth) => findAlerts({ today: "2027-01-10", budgets, budgetMonth, transactions: [spend("2027-01-05", 45, "Lazer")] }).alerts.length;
  assert.deepEqual([alerts("2026-11"), alerts("2027-01")], [1, 0]);
});

test("o orçamento é geral e aparece em qualquer mês", () => {
  const row = (month, category, limitAmount) => ({ month: `${month}-01`, category, limitAmount });
  const see = (budgets, month, copiedMonth = "2026-12") => getGeneralBudgets({ budgets, month, currentMonth: "2026-12", copiedMonth }).map((item) => [item.category, item.limitAmount]);
  const budgets = [row("2026-12", "Lazer", 50), row("2026-12", "Saúde", 90), row("2026-10", "Lazer", 30)];
  assert.deepEqual(see(budgets, "2027-01"), [["Lazer", 50], ["Saúde", 90]]);
  assert.deepEqual(see(budgets, "2027-08"), see(budgets, "2026-12"));
  assert.deepEqual(see(budgets, "2026-11"), [["Lazer", 30]]);
  assert.deepEqual(see(budgets, "2026-08"), [["Lazer", 50], ["Saúde", 90]]);
  // Um mês futuro com limite próprio não esconde os outros, nem quando ele chega.
  const mixed = [...budgets, row("2027-01", "Saúde", 100)];
  assert.deepEqual(see(mixed, "2027-02"), [["Lazer", 50], ["Saúde", 100]]);
  assert.deepEqual(getMonthBudgets(mixed, "2027-01", "2026-12").map((item) => [item.category, item.limitAmount]), [["Saúde", 100], ["Lazer", 50]]);
  // Quem apagou tudo em dezembro não recebe de volta os limites de outubro.
  assert.deepEqual(getMonthBudgets([row("2026-10", "Lazer", 30)], "2027-01", "2026-12"), []);
});

test("meta acompanha a conta ou o investimento ligado a ela", () => {
  const portfolio = { summary: { count: 2, currentValue: 3000 }, positions: [{ id: "i", ticker: "TEST3", totalQuantity: 1, currentValue: null, positionCost: 1000 }, { id: "z", ticker: "FIM3", totalQuantity: 0 }] };
  const sources = listGoalSources({
    accounts: [{ id: "a", name: "Conta", type: "Conta corrente", openingBalance: 500 }, { id: "c", name: "Cartão", type: "Cartão de crédito" }],
    transactions: [], portfolio, fixedIncome: [{ id: "f", name: "CDB", currentAmount: null, amountInvested: 2000 }], today: "2027-01-10",
  });
  assert.deepEqual(sources.map((item) => [item.key, item.value]), [["account:a", 500], ["portfolio", 3000], ["fixed:f", 2000], ["asset:i", 1000]]);
  const goal = { id: "g", targetAmount: 1000, savedAmount: 10, deadline: null };
  assert.equal(resolveGoal(goal, { source: "account:a" }, sources).savedAmount, 500);
  assert.equal(resolveGoal(goal, undefined, sources).savedAmount, 10);
  const several = resolveGoal(goal, { sources: ["account:a", "fixed:f"] }, sources);
  assert.deepEqual([several.savedAmount, several.sources.length, several.isSourceMissing], [2500, 2, false]);
  const partial = resolveGoal(goal, { sources: ["fixed:f", "fixed:x"] }, sources);
  assert.deepEqual([partial.savedAmount, partial.isSourceMissing], [2000, true]);
  const lost = resolveGoal(goal, { source: "fixed:x" }, sources);
  assert.deepEqual([lost.savedAmount, lost.isSourceMissing], [10, true]);
  assert.equal(isSourceTaken("portfolio", ["asset:i"]), true);
  assert.equal(isSourceTaken("fixed:f", ["portfolio"]), true);
  assert.equal(isSourceTaken("fixed:f", ["asset:i", "account:a"]), false);
  assert.equal(isSourceTaken("account:a", ["portfolio"]), false);
});

test("mostra quando a meta chega e quanto falta guardar para o prazo", () => {
  const goal = { targetAmount: 1200, savedAmount: 200, rate: 0, deadline: "2027-06-30" };
  const slow = projectGoal({ goal, monthly: 100, today: "2027-01-10" });
  assert.deepEqual([slow.months, slow.arrival, slow.needed, slow.isOnTime, slow.points.length, slow.points.at(-1).total], [10, "2027-11", 200, false, 10, 1200]);
  assert.equal(projectGoal({ goal, monthly: 200, today: "2027-01-10" }).isOnTime, true);
  const stopped = projectGoal({ goal, monthly: 0, today: "2027-01-10" });
  assert.deepEqual([stopped.months, stopped.arrival, stopped.isOnTime, stopped.points], [null, null, false, []]);
  assert.equal(projectGoal({ goal: { ...goal, savedAmount: 1200 }, monthly: 0, today: "2027-01-10" }).isDone, true);
  // Guardar o valor calculado precisa bastar também quando há rendimento.
  const withRate = { ...goal, rate: 10, targetAmount: 50000, deadline: "2030-01-31" };
  const { needed } = projectGoal({ goal: withRate, monthly: 0, today: "2027-01-10" });
  assert.equal(projectGoal({ goal: withRate, monthly: needed, today: "2027-01-10" }).months, 36);
});

test("aposentadoria desconta a inflação e fecha as contas", () => {
  const base = { age: 30, retireAge: 65, untilAge: 90, income: 5000, otherIncome: 0, initial: 10000, monthly: 500, annual: 9, inflation: 4.5, mode: "keep" };
  // Conferido por fora, com a fórmula de valor futuro.
  const real = 1.09 / 1.045;
  const rate = real ** (1 / 12) - 1;
  const total = 10000 * real ** 35 + 500 * (real ** 35 - 1) / rate;
  const plan = planRetirement(base);
  near(plan.total, total);
  near(plan.monthlyIncome, total * rate);
  near(plan.target, 5000 / rate);
  near(plan.futureIncome, total * rate * 1.045 ** 35, 0.1);
  for (const mode of ["keep", "spend"]) {
    const { needed } = planRetirement({ ...base, mode });
    const enough = planRetirement({ ...base, mode, monthly: needed });
    near(enough.monthlyIncome, 5000, 0.1);
    assert.ok(enough.earliest <= 65 && enough.earliest >= 64, String(enough.earliest));
  }
  assert.ok(planRetirement({ ...base, mode: "spend" }).monthlyIncome > plan.monthlyIncome);
  // Sem ganho acima da inflação, usar aos poucos é só dividir pelos meses.
  const flat = planRetirement({ ...base, annual: 4.5, mode: "spend" });
  near(flat.monthlyIncome, (10000 + 500 * 420) / 300, 0.05);
  assert.match(planRetirement({ ...base, annual: 4.5 }).error, /acima da inflação/);
  const covered = planRetirement({ ...base, otherIncome: 6000 });
  assert.deepEqual([covered.target, covered.needed, covered.earliest], [0, 0, 30]);
});

test("toda página continua alcançável pelo menu reduzido", () => {
  assert.equal(menuItems.length, 7);
  for (const page of ["Visão Geral", "Lançamentos", "Recorrências", "Exportar", "Contas", "Open Finance", "Orçamentos", "Metas", "Aposentadoria", "Investimentos", "Ferramentas", "Avisos"]) assert.ok(findMenuItem(page), page);
  assert.equal(findMenuItem("Inexistente"), undefined);
});
