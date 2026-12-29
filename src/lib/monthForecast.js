import {
  addDays, CARD_TYPE, countsInBudget, findRecurring, getAccountBalance, getCardBill, merchantKey, roundMoney, shiftMonth, signedValue,
} from "./finance.js";

// Fim de semana e feriado atrasam cobranças e salários: até aqui, o item ainda é esperado.
const lateDays = 5;
const ignoredIncome = ["Proventos", "Reembolsos", "Investimentos"];

function median(values) {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const getMonthEnd = (month) => addDays(`${shiftMonth(month, 1)}-01`, -1);

/** Receitas que caíram em pelo menos três dos últimos quatro meses. Somar por mês cobre salário pago em duas vezes. */
export function findRecurringIncome(transactions, today) {
  const month = today.slice(0, 7);
  const months = [1, 2, 3, 4].map((amount) => shiftMonth(month, -amount));
  const groups = new Map();
  for (const item of transactions) {
    if (item.type !== "income" || !countsInBudget(item) || !item.date || item.date > today || ignoredIncome.includes(item.category)) continue;
    const key = merchantKey(item);
    if (key.length < 3) continue;
    const group = groups.get(key) ?? { name: item.counterpart || item.description, totals: new Map(), days: new Map() };
    const itemMonth = item.date.slice(0, 7);
    group.totals.set(itemMonth, (group.totals.get(itemMonth) ?? 0) + item.value);
    group.days.set(itemMonth, Math.max(group.days.get(itemMonth) ?? 0, Number(item.date.slice(8))));
    groups.set(key, group);
  }
  return [...groups].flatMap(([key, group]) => {
    const found = months.filter((item) => group.totals.has(item));
    if (found.length < 3) return [];
    const missing = roundMoney(median(found.map((item) => group.totals.get(item))) - (group.totals.get(month) ?? 0));
    const day = Math.min(median(found.map((item) => group.days.get(item))), Number(getMonthEnd(month).slice(8)));
    const date = `${month}-${String(Math.round(day)).padStart(2, "0")}`;
    // Diferenças pequenas são variação do valor, não um pagamento que falta.
    return missing > median(found.map((item) => group.totals.get(item))) * 0.2 && date >= addDays(today, -lateDays)
      ? [{ key, name: group.name, date, amount: missing }] : [];
  });
}

/** Fatura a pagar e, quando ela já fechou, também a seguinte, que está recebendo compras. */
function listBills(account, today) {
  const bill = getCardBill(account, today);
  if (!bill) return [];
  const { due, estimatedOpen } = account.bankInfo;
  const hasNext = !bill.estimated && estimatedOpen > 0 && due > bill.due;
  return [bill, ...(hasNext ? [{ due, amount: estimatedOpen / 100 }] : [])]
    .map((item, index) => ({ key: `${account.id}-${index}`, name: account.name, date: item.due, amount: item.amount }));
}

/** Quanto deve sobrar no último dia do mês, já separando o dinheiro das faturas que vencem depois. */
export function forecastMonth({ accounts, transactions, dividends, today }) {
  const month = today.slice(0, 7);
  const end = getMonthEnd(month);
  const wallets = accounts.filter((account) => account.type !== CARD_TYPE);
  const walletIds = new Set(wallets.map((account) => account.id));
  const own = transactions.filter((item) => walletIds.has(item.accountId));
  const balance = roundMoney(wallets.reduce((total, account) => total + getAccountBalance(account, own, today), 0));

  // O que já foi lançado com data futura vale mais do que a estimativa do mesmo item.
  const scheduled = own.filter((item) => item.date > today && item.date <= end && !item.ignored);
  const scheduledKeys = new Set(scheduled.map(merchantKey));
  const isExpected = (item) => item.date >= addDays(today, -lateDays) && item.date <= end && !scheduledKeys.has(item.key);

  const recurring = findRecurring(own, today);
  const costs = recurring.map((item) => ({ key: item.key, name: item.name, date: item.nextDate, amount: item.amount })).filter(isExpected);
  const incomes = findRecurringIncome(own, today).filter(isExpected);
  const allBills = accounts.filter((account) => account.type === CARD_TYPE).flatMap((account) => listBills(account, today));
  const bills = allBills.filter((item) => item.date && item.date <= end);
  const laterBills = allBills.filter((item) => !item.date || item.date > end);
  const payouts = dividends.filter((item) => item.paymentDate > today && item.paymentDate <= end)
    .map((item) => ({ key: item.id, name: item.assetLabel, date: item.paymentDate, amount: item.amount }));

  const recurringKeys = new Set(recurring.map((item) => item.key));
  const months = [1, 2, 3].map((amount) => shiftMonth(month, -amount)).filter((item) => own.some((row) => row.date?.startsWith(item)));
  const everydayTotals = months.map((item) => own.reduce((total, row) => (
    row.date?.startsWith(item) && row.type === "expense" && countsInBudget(row) && !recurringKeys.has(merchantKey(row)) ? total + row.value : total
  ), 0));
  const daysLeft = Number(end.slice(8)) - Number(today.slice(8));
  const everyday = roundMoney(median(everydayTotals) / 30 * daysLeft);

  const sum = (items) => roundMoney(items.reduce((total, item) => total + item.amount, 0));
  const lines = [
    { key: "income", label: "Receitas que se repetem", amount: sum(incomes), items: incomes },
    { key: "dividends", label: "Proventos previstos", amount: sum(payouts), items: payouts },
    { key: "bills", label: "Faturas de cartão", amount: -sum(bills), items: bills },
    { key: "recurring", label: "Contas recorrentes", amount: -sum(costs), items: costs },
    { key: "scheduled", label: "Lançamentos futuros", amount: roundMoney(scheduled.reduce((total, item) => total + signedValue(item), 0)),
      items: scheduled.map((item) => ({ key: item.id, name: item.description, date: item.date, amount: item.value })) },
    { key: "everyday", label: "Gastos do dia a dia", amount: -everyday, items: [] },
    { key: "laterBills", label: "Faturas que vencem depois", amount: -sum(laterBills), items: laterBills },
  ].filter((line) => line.amount !== 0)
    .map((line) => ({ ...line, items: line.items.sort((first, second) => (first.date ?? "9999").localeCompare(second.date ?? "9999")) }));
  const total = roundMoney(lines.reduce((sumOfLines, line) => sumOfLines + line.amount, balance));
  return { end, daysLeft, balance, lines, total, accountTotal: roundMoney(total + sum(laterBills)) };
}
