import { countsInBudget, expensesByCategory, getOwnValue, roundMoney, shiftMonth, sumType, sumUnmatched } from "./finance.js";

export function median(values) {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Orçamentos que valem no mês. O que falta vem do último mês que tinha limites.
 * `copiedMonth` é o último mês já repetido: o que não está nele, ou depois dele, a pessoa apagou.
 */
export function getMonthBudgets(budgets, month, copiedMonth = null) {
  const own = budgets.filter((item) => item.month.startsWith(month));
  const isPending = copiedMonth !== null && copiedMonth < month;
  if (copiedMonth === month || (own.length > 0 && !isPending)) return own;
  const source = budgets.map((item) => item.month.slice(0, 7)).filter((item) => item < month && (!isPending || item >= copiedMonth)).sort().at(-1);
  if (!source) return own;
  return [...own, ...budgets.filter((item) => item.month.startsWith(source) && !own.some((other) => other.category === item.category))];
}

/**
 * O orçamento geral visto de qualquer mês. Os meses futuros seguem os limites de hoje.
 * Os passados mostram os limites da época ou, se ainda não existiam, os de hoje.
 */
export function getGeneralBudgets({ budgets, month, currentMonth, copiedMonth }) {
  const general = getMonthBudgets(budgets, currentMonth, copiedMonth);
  if (month === currentMonth) return general;
  if (month < currentMonth) {
    const past = getMonthBudgets(budgets, month);
    return past.length > 0 ? past : general;
  }
  const byCategory = new Map(general.map((item) => [item.category, item]));
  budgets.filter((item) => item.month.slice(0, 7) > currentMonth && item.month.slice(0, 7) <= month)
    .sort((first, second) => first.month.localeCompare(second.month)).forEach((item) => byCategory.set(item.category, item));
  return [...byCategory.values()];
}

/** Até `count` meses completos antes de `month`. O primeiro mês do histórico só entra se tiver dados desde o começo. */
export function getHistoryMonths(transactions, month, count = 3) {
  const dates = transactions.map((item) => item.date).filter(Boolean).sort();
  if (dates.length === 0) return [];
  const first = Number(dates[0].slice(8)) <= 7 ? dates[0].slice(0, 7) : shiftMonth(dates[0].slice(0, 7), 1);
  return Array.from({ length: count }, (_, index) => shiftMonth(month, -index - 1)).filter((item) => item >= first);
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

/** Quanto investir por mês antes de a pessoa mudar. Os 8% são perto de 4% de inflação e mais 4% de aumento de verdade. */
export const defaultInvesting = { amount: 900, raise: 8, year: 2026 };

/** Valor do ano pedido, em reais inteiros: sobe todo janeiro a partir do ano em que foi definido. */
export function getPlannedInvestment({ amount, raise, year }, wantedYear) {
  const years = Math.max(wantedYear - year, 0);
  return years === 0 ? amount : Math.round(amount * (1 + raise / 100) ** years);
}

/** Divisão de um mês comum: renda, limites, investimento planejado e a sobra. */
export function getBudgetPlan({ transactions, limits, currentMonth, invested }) {
  const income = getUsualIncome(transactions, currentMonth);
  const total = roundMoney(limits.reduce((sum, item) => sum + item.limitAmount, 0));
  return { income, invested, limits: total, left: roundMoney(income - total - invested) };
}

const sumCategory = (transactions, category, month) => roundMoney(transactions.reduce((total, item) => (
  item.type === "expense" && item.category === category && item.date?.startsWith(month) && countsInBudget(item) ? total + getOwnValue(item) : total
), 0));

/** Gasto da categoria nos últimos seis meses completos em que ela tinha limite, do mais novo para o mais antigo. */
export function getLimitHistory({ budgets, category, transactions, currentMonth }) {
  return getHistoryMonths(transactions, currentMonth, 6)
    .filter((month) => budgets.some((item) => item.category === category && item.month.startsWith(month)))
    .map((month) => sumCategory(transactions, category, month));
}

/**
 * Limites que não combinam mais com os gastos, sempre comparando com o limite de hoje.
 * Aumenta se passou nos três últimos meses ou em quatro dos seis últimos. Passar por menos de 5% não conta.
 * Diminui se em três meses ou mais, contando o atual, o gasto nunca chegou a 70% do limite.
 */
export function reviewBudgets({ budgets, transactions, currentMonth }) {
  return budgets.filter((item) => item.month.startsWith(currentMonth)).flatMap((budget) => {
    const spent = getLimitHistory({ budgets, category: budget.category, transactions, currentMonth });
    if (spent.length < 3) return [];
    const isOver = (value) => value > budget.limitAmount * 1.05;
    const over = spent.filter(isOver).length;
    const isRecent = spent.slice(0, 3).every(isOver);
    const base = { budget, months: spent.length, over };
    if (isRecent || over >= 4) {
      const typical = roundMoney(median(isRecent ? spent.slice(0, 3) : spent));
      return [{ ...base, typical, limitAmount: roundLimit(typical) }];
    }
    // O mês atual ainda não acabou, mas já basta para mostrar que o limite não está sobrando.
    const highest = Math.max(...spent, sumCategory(transactions, budget.category, currentMonth));
    const limitAmount = roundLimit(highest);
    return highest > 0 && highest < budget.limitAmount * 0.7 && limitAmount < budget.limitAmount ? [{ ...base, typical: roundMoney(median(spent)), limitAmount }] : [];
  });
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
