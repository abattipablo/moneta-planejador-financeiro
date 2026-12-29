import { countsInBudget, expensesByCategory, roundMoney, shiftMonth } from "./finance.js";

export function median(values) {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Orçamentos que valem no mês. Sem nenhum cadastrado, repete os do último mês que tinha.
 * `copiedMonth` é o último mês já repetido: se foi este e está vazio, a pessoa apagou todos.
 */
export function getMonthBudgets(budgets, month, copiedMonth = null) {
  const own = budgets.filter((item) => item.month.startsWith(month));
  if (own.length > 0 || copiedMonth === month) return own;
  const source = budgets.map((item) => item.month.slice(0, 7)).filter((item) => item < month).sort().at(-1);
  return source ? budgets.filter((item) => item.month.startsWith(source)) : [];
}

/** Até três meses completos antes de `month`. O primeiro mês do histórico só entra se tiver dados desde o começo. */
export function getHistoryMonths(transactions, month) {
  const dates = transactions.map((item) => item.date).filter(Boolean).sort();
  if (dates.length === 0) return [];
  const first = Number(dates[0].slice(8)) <= 7 ? dates[0].slice(0, 7) : shiftMonth(dates[0].slice(0, 7), 1);
  return [1, 2, 3].map((amount) => shiftMonth(month, -amount)).filter((item) => item >= first);
}

const roundLimit = (value) => {
  const step = value < 100 ? 5 : value < 1000 ? 10 : 50;
  return Math.ceil(value / step - 1e-9) * step;
};

/** Limites pela mediana dos últimos meses, que não se deixa levar por um mês fora do comum. */
export function suggestBudgets({ transactions, monthBudgets, currentMonth }) {
  const months = getHistoryMonths(transactions, currentMonth);
  const taken = new Set(["Outros", ...monthBudgets.map((item) => item.category)]);
  const totals = months.map((month) => new Map(expensesByCategory(transactions.filter((item) => item.date?.startsWith(month)))
    .map((item) => [item.category, item.total])));
  const suggestions = [...new Set(totals.flatMap((item) => [...item.keys()]))].filter((category) => !taken.has(category))
    .map((category) => ({ category, average: roundMoney(median(totals.map((item) => item.get(category) ?? 0))) }))
    .filter((item) => item.average >= 5)
    .map((item) => ({ ...item, limitAmount: roundLimit(item.average) }))
    .sort((first, second) => second.average - first.average);
  return { months: months.length, suggestions };
}

/** Quanto a categoria deve fechar no mês: o gasto de hoje mais o que costuma ser gasto deste dia em diante. */
export function projectBudget({ category, transactions, today }) {
  const month = today.slice(0, 7);
  const day = today.slice(8);
  const rows = transactions.filter((item) => item.type === "expense" && item.category === category && item.date && countsInBudget(item));
  const sum = (items) => items.reduce((total, item) => total + item.value, 0);
  const spent = sum(rows.filter((item) => item.date.startsWith(month)));
  const months = getHistoryMonths(transactions, month);
  if (months.length === 0) return null;
  return roundMoney(spent + median(months.map((item) => sum(rows.filter((row) => row.date.startsWith(item) && row.date.slice(8) > day)))));
}
