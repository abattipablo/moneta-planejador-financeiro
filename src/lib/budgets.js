import { countsInBudget, expensesByCategory, getOwnValue, roundMoney, shiftMonth, sumType, sumUnmatched } from "./finance.js";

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

/** Renda de um mês comum: o salário ou, sem ele, tudo o que entrou de receita. */
export function getUsualIncome(transactions, currentMonth) {
  const months = getHistoryMonths(transactions, currentMonth);
  const sum = (rows) => median(months.map((month) => sumType(rows.filter((item) => item.date?.startsWith(month)), "income")));
  return roundMoney(sum(transactions.filter((item) => item.category === "Salário")) || sum(transactions));
}

/**
 * Limites pela mediana dos últimos meses, que não se deixa levar por um mês fora do comum.
 * Se a soma passar da renda, todos diminuem na mesma proporção.
 */
export function suggestBudgets({ transactions, monthBudgets, currentMonth }) {
  const months = getHistoryMonths(transactions, currentMonth);
  const taken = new Set(["Outros", ...monthBudgets.map((item) => item.category)]);
  const totals = months.map((month) => {
    const rows = transactions.filter((item) => item.date?.startsWith(month));
    // O que foi devolvido sem compra identificada sai das compras no cartão, em partes iguais. As contas fixas ficam como estão.
    const credit = rows.filter((item) => item.method === "credit");
    const spent = sumType(credit, "expense");
    const paidBack = spent > 0 ? Math.min(sumUnmatched(rows) / spent, 1) : 0;
    const onCard = new Map(expensesByCategory(credit).map((item) => [item.category, item.total]));
    return new Map(expensesByCategory(rows).map((item) => [item.category, item.total - (onCard.get(item.category) ?? 0) * paidBack]));
  });
  const suggestions = [...new Set(totals.flatMap((item) => [...item.keys()]))].filter((category) => !taken.has(category))
    .map((category) => ({ category, average: roundMoney(median(totals.map((item) => item.get(category) ?? 0))) }))
    .filter((item) => item.average >= 5)
    .map((item) => ({ ...item, limitAmount: roundLimit(item.average) }))
    .sort((first, second) => second.average - first.average);
  const income = getUsualIncome(transactions, currentMonth);
  const available = income - monthBudgets.reduce((total, item) => total + item.limitAmount, 0);
  const total = suggestions.reduce((sum, item) => sum + item.limitAmount, 0);
  const isReduced = income > 0 && available > 0 && total > available;
  return {
    months: months.length, income, isReduced,
    suggestions: isReduced
      ? suggestions.map((item) => ({ ...item, limitAmount: Math.max(Math.floor(item.limitAmount * available / total / 5) * 5, 5) }))
      : suggestions,
  };
}

/** Quanto a categoria deve fechar no mês: o gasto de hoje mais o que costuma ser gasto deste dia em diante. */
export function projectBudget({ category, transactions, today }) {
  const month = today.slice(0, 7);
  const day = today.slice(8);
  const rows = transactions.filter((item) => item.type === "expense" && item.category === category && item.date && countsInBudget(item));
  const sum = (items) => items.reduce((total, item) => total + getOwnValue(item), 0);
  const spent = sum(rows.filter((item) => item.date.startsWith(month)));
  const months = getHistoryMonths(transactions, month);
  if (months.length === 0) return null;
  return roundMoney(spent + median(months.map((item) => sum(rows.filter((row) => row.date.startsWith(item) && row.date.slice(8) > day)))));
}
