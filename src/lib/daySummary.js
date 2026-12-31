import { getMonthBudgets } from "./budgets.js";
import {
  addDays, countsInBudget, expensesByCategory, getOwnValue, getUpcoming, roundMoney, sumOwnExpense, sumUnmatched,
} from "./finance.js";

// Contas do resumo do dia, sem tela nem banco de dados: servem ao app, aos avisos e, no futuro, a um widget.
// `transactions` deve vir de prepareTransactions: com as pendentes do cartão e a parte de outras pessoas separada.

export const CRYPTO_TYPE = "Criptomoedas";

/** Ativos que a pessoa ainda tem, com a quantidade de hoje. */
export function getHeldAssets(investments, operations) {
  const quantities = new Map();
  for (const { investmentId, operationType, quantity } of operations) {
    quantities.set(investmentId, (quantities.get(investmentId) ?? 0) + (operationType === "buy" ? quantity : -quantity));
  }
  return investments.map(({ id, ticker, type }) => ({ ticker, type, quantity: Number((quantities.get(id) ?? 0).toFixed(8)) }))
    .filter((item) => item.quantity > 0);
}

/** Quando o banco foi consultado. Com várias contas, vale a mais atrasada. */
export function getBankSync(accounts) {
  const linked = accounts.filter((account) => account.bankId);
  return { isLinked: linked.length > 0, syncedAt: linked.map((account) => account.bankSyncedAt).filter(Boolean).sort()[0] ?? null };
}

export function formatSyncTime(syncedAt) {
  const format = (options) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...options }).format(new Date(syncedAt));
  return `${format({ day: "2-digit", month: "2-digit" })} às ${format({ hour: "2-digit", minute: "2-digit" })}`;
}

const isExpense = (item) => item.type === "expense" && countsInBudget(item);

/**
 * Gastos do dia (ou dos últimos `days` dias, com hoje), do maior para o menor, e o que resta dos orçamentos do mês, com as mesmas contas da Visão Geral.
 * Compras de outras pessoas ficam em `items` com `ownValue` zero e fora do total. `paidBack` já saiu do total.
 */
export function summarizeSpending({ transactions, budgets, budgetMonth = null, days = 1, today }) {
  const month = today.slice(0, 7);
  const start = addDays(today, 1 - days);
  const rows = transactions.filter((item) => item.date >= start && item.date <= today);
  const items = rows.filter(isExpense).sort((first, second) => getOwnValue(second) - getOwnValue(first));
  const spent = new Map(expensesByCategory(transactions.filter((item) => item.date?.startsWith(month)))
    .map((item) => [item.category, item.total]));
  const categories = getMonthBudgets(budgets, month, budgetMonth).map(({ category, limitAmount }) => {
    const total = spent.get(category) ?? 0;
    return { category, limit: limitAmount, spent: total, left: roundMoney(limitAmount - total) };
  }).sort((first, second) => first.left / first.limit - second.left / second.limit);
  const sum = (key) => roundMoney(categories.reduce((total, item) => total + item[key], 0));
  return {
    items, total: sumOwnExpense(rows), paidBack: sumUnmatched(rows),
    budget: categories.length > 0 ? { limit: sum("limit"), spent: sum("spent"), left: sum("left"), categories } : null,
  };
}

/**
 * Variação dos ativos. `base` escolhe a comparação: "previous" (dia) ou "weekAgo" (sete dias).
 * A bolsa e as criptomoedas ficam separadas porque o dia de cada uma termina em um horário diferente.
 */
export function summarizePortfolio(held, quotes, base = "previous") {
  const quoteOf = new Map(quotes.map((item) => [item.ticker, item]));
  const found = held.filter(({ ticker }) => quoteOf.get(ticker)?.price > 0 && quoteOf.get(ticker)[base] > 0);
  const isCrypto = (item) => item.type === CRYPTO_TYPE;
  const marketDate = found.filter((item) => !isCrypto(item)).map((item) => quoteOf.get(item.ticker).date).sort().at(-1) ?? null;
  const items = found.map((item) => {
    const quote = quoteOf.get(item.ticker);
    // Quem não foi negociado no último pregão não variou nele.
    const start = base === "previous" && !isCrypto(item) && quote.date < marketDate ? quote.price : quote[base];
    return {
      ticker: item.ticker, isCrypto: isCrypto(item), price: quote.price, percent: (quote.price / start - 1) * 100,
      value: item.quantity * quote.price, change: item.quantity * (quote.price - start),
    };
  }).sort((first, second) => Math.abs(second.percent) - Math.abs(first.percent));
  const total = (rows) => {
    if (rows.length === 0) return null;
    const value = rows.reduce((sum, item) => sum + item.value, 0);
    const change = rows.reduce((sum, item) => sum + item.change, 0);
    return { value: roundMoney(value), change: roundMoney(change), percent: change / (value - change) * 100 };
  };
  return {
    marketDate, items, market: total(items.filter((item) => !item.isCrypto)), crypto: total(items.filter((item) => item.isCrypto)),
    missing: held.filter((item) => !found.includes(item)).map((item) => item.ticker),
  };
}

/** Proventos que caem hoje e nos próximos dias. Recebe a lista de buildDividends. */
export function summarizeDividends(dividends, today, days = 30) {
  const limit = addDays(today, days);
  const current = dividends.filter((item) => item.paymentDate === today);
  return {
    today: current, todayTotal: roundMoney(current.reduce((total, item) => total + item.amount, 0)),
    upcoming: dividends.filter((item) => item.paymentDate > today && item.paymentDate <= limit)
      .sort((first, second) => first.paymentDate.localeCompare(second.paymentDate)),
  };
}

/** Os sete dias completos até ontem contra os sete anteriores, e o que vence nos próximos sete. */
export function summarizeWeek({ accounts, transactions, fixedIncome = [], today }) {
  const sumDays = (first, last) => sumOwnExpense(transactions.filter((item) => item.date >= first && item.date <= last));
  const limit = addDays(today, 7);
  const maturities = fixedIncome.filter((item) => item.maturityDate >= today && item.maturityDate <= limit)
    .map((item) => ({ key: `bond-${item.id}`, name: item.name, date: item.maturityDate, amount: item.currentAmount ?? item.amountInvested, kind: "Investimento" }));
  return {
    start: addDays(today, -7), end: addDays(today, -1),
    total: sumDays(addDays(today, -7), addDays(today, -1)), previous: sumDays(addDays(today, -14), addDays(today, -8)),
    upcoming: [...getUpcoming(accounts, transactions, today, 7), ...maturities]
      .sort((first, second) => first.date.localeCompare(second.date)),
  };
}
