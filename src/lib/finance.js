export const CARD_TYPE = "Cartão de crédito";

export const baseCategories = [
  "Alimentação", "Assinaturas", "Moradia", "Transporte", "Lazer", "Salário", "Investimentos", "Outros",
];
export const allCategories = [
  "Alimentação", "Supermercado", "Moradia", "Contas da casa", "Transporte", "Saúde", "Educação",
  "Assinaturas", "Compras", "Lazer", "Viagens", "Impostos e taxas", "Pix e transferências",
  "Salário", "Rendimentos", "Proventos", "Reembolsos", "Investimentos", "Outros",
];
export const incomeCategories = ["Salário", "Rendimentos", "Proventos", "Reembolsos", "Pix e transferências", "Outros"];
export const expenseCategories = allCategories.filter(
  (item) => !["Salário", "Rendimentos", "Proventos", "Reembolsos", "Investimentos"].includes(item),
);

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatMoney = (value) => currency.format(value);
export const roundMoney = (value) => Math.round(value * 100) / 100 || 0;

export function toIsoDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export const getToday = () => toIsoDate(new Date());
export function formatDate(date, options) {
  return date ? new Intl.DateTimeFormat("pt-BR", options).format(new Date(`${date}T12:00:00`)) : "Sem data";
}
export function formatMonth(month, style = "long") {
  return formatDate(`${month}-01`, style === "short" ? { month: "short" } : { month: "long", year: "numeric" });
}
export function shiftMonth(month, amount) {
  const [year, number] = month.split("-").map(Number);
  return toIsoDate(new Date(year, number - 1 + amount, 1)).slice(0, 7);
}
export function addDays(date, amount) {
  const result = new Date(`${date}T12:00:00`);
  result.setDate(result.getDate() + amount);
  return toIsoDate(result);
}
const daysBetween = (first, second) =>
  Math.round((new Date(`${second}T12:00:00`) - new Date(`${first}T12:00:00`)) / 86400000);

export function normalizeText(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Identifica o mesmo estabelecimento em lançamentos diferentes. */
export function merchantKey(transaction) {
  return normalizeText(transaction.counterpart || transaction.description)
    .replace(/\d{2,}/g, "").replace(/[*#._-]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Transferências próprias, faturas pagas e itens desconsiderados mexem no saldo, mas não são gasto nem receita. */
export function countsInBudget(transaction) {
  return !transaction.ignored && (transaction.classification ?? "ordinary") === "ordinary";
}

export const signedValue = (transaction) =>
  transaction.type === "income" ? transaction.value : -transaction.value;

/** A parte do gasto que é da pessoa. O resto foi comprado para alguém que paga de volta. */
export const getOwnValue = (transaction) => transaction.ownValue ?? transaction.value;

/** Dinheiro devolvido que não bateu com nenhuma compra. */
export const sumUnmatched = (transactions) =>
  roundMoney(transactions.reduce((total, item) => total + (item.classification === "payback" ? item.unmatched ?? 0 : 0), 0));

/** Despesas menos tudo o que outras pessoas pagaram de volta. */
export const sumOwnExpense = (transactions) => roundMoney(Math.max(sumType(transactions, "expense") - sumUnmatched(transactions), 0));

export function sumType(transactions, type) {
  return roundMoney(transactions.reduce((total, transaction) => (
    transaction.type === type && countsInBudget(transaction) ? total + getOwnValue(transaction) : total
  ), 0));
}

export function getAccountBalance(account, transactions, today = getToday()) {
  return roundMoney(transactions.reduce((total, transaction) => (
    transaction.accountId === account.id && transaction.date <= today ? total + signedValue(transaction) : total
  ), account.openingBalance ?? 0));
}

export function filterByPeriod(transactions, period, today = getToday()) {
  const [type, value] = period.split(":");
  if (type === "days") {
    const start = addDays(today, 1 - Number(value));
    return transactions.filter((item) => item.date >= start && item.date <= today);
  }
  if (type !== "range") return transactions.filter((item) => item.date?.startsWith(value));
  const month = today.slice(0, 7);
  const first = shiftMonth(month, 1 - Number(value));
  return transactions.filter((item) => item.date && item.date.slice(0, 7) >= first && item.date.slice(0, 7) <= month);
}

export function monthlySeries(transactions, lastMonth, count = 6) {
  return Array.from({ length: count }, (_, index) => {
    const month = shiftMonth(lastMonth, index - count + 1);
    const items = transactions.filter((item) => item.date?.startsWith(month));
    return { month, income: sumType(items, "income"), expense: sumOwnExpense(items) };
  });
}

export function expensesByCategory(transactions) {
  const totals = new Map();
  for (const item of transactions) {
    if (item.type !== "expense" || !countsInBudget(item)) continue;
    totals.set(item.category, (totals.get(item.category) ?? 0) + getOwnValue(item));
  }
  return [...totals].map(([category, total]) => ({ category, total: roundMoney(total) })).filter((item) => item.total > 0)
    .sort((first, second) => second.total - first.total);
}

function median(values) {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Cobranças mensais: ao menos três meses, uma por mês, com intervalo e valor parecidos.
 * Parcelas ficam de fora porque têm fim.
 */
export function findRecurring(transactions, today = getToday()) {
  const groups = new Map();
  for (const item of transactions) {
    if (item.type !== "expense" || !countsInBudget(item) || !item.date || item.date > today) continue;
    if (/\b\d{1,2}\s?(?:\/|de)\s?\d{1,2}\b/.test(item.description)) continue;
    const key = merchantKey(item);
    if (key.length < 3) continue;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const result = [];
  for (const [key, group] of groups) {
    const items = group.sort((first, second) => first.date.localeCompare(second.date)).slice(-12);
    if (items.length < 3) continue;
    const gaps = items.slice(1).map((item, index) => daysBetween(items[index].date, item.date));
    if (gaps.some((gap) => gap < 20 || gap > 45)) continue;
    const amounts = items.map((item) => item.value);
    const typical = median(amounts);
    if (amounts.some((amount) => Math.abs(amount - typical) > typical * 0.3)) continue;
    const last = items.at(-1);
    if (daysBetween(last.date, today) > 45) continue;
    const [year, month, day] = last.date.split("-").map(Number);
    const lastDay = new Date(year, month + 1, 0).getDate();
    const previous = items.at(-2).value;
    result.push({
      key, name: last.counterpart || last.description, category: last.category, amount: last.value,
      lastDate: last.date, nextDate: toIsoDate(new Date(year, month, Math.min(day, lastDay))),
      occurrences: items.length, change: roundMoney(last.value - previous),
    });
  }
  return result.sort((first, second) => second.amount - first.amount);
}

export function getCardBill(account, today = getToday()) {
  const info = account.bankInfo;
  if (!info) return null;
  const open = (info.bills ?? []).filter((bill) => bill.due >= today && (bill.paid ?? 0) < bill.total)[0];
  if (open) return { due: open.due, amount: roundMoney((open.total - (open.paid ?? 0)) / 100), estimated: false };
  if (info.estimatedOpen) {
    return { due: info.due && info.due >= today ? info.due : null, amount: info.estimatedOpen / 100, estimated: true };
  }
  return null;
}

export function getUpcoming(accounts, transactions, today = getToday(), days = 30) {
  const limit = addDays(today, days);
  const bills = accounts.flatMap((account) => {
    const bill = getCardBill(account, today);
    return bill?.due ? [{ key: `bill-${account.id}`, name: `Fatura ${account.name}`, date: bill.due, amount: bill.amount, kind: bill.estimated ? "Fatura parcial" : "Fatura" }] : [];
  });
  const recurring = findRecurring(transactions, today).map((item) => ({
    key: item.key, name: item.name, date: item.nextDate, amount: item.amount, kind: "Recorrente",
  }));
  return [...bills, ...recurring].filter((item) => item.date >= today && item.date <= limit)
    .sort((first, second) => first.date.localeCompare(second.date));
}

// Textos que começam com estes sinais seriam executados como fórmula pela planilha.
export function csvCell(value) {
  const text = String(value ?? "");
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}

/** Ponto e vírgula e marca de UTF-8, como o Excel em português espera. */
export function toCsv(headers, rows) {
  return `\ufeff${[headers, ...rows].map((row) => row.join(";")).join("\r\n")}`;
}

export function buildCsv(transactions, accounts) {
  const names = new Map(accounts.map((account) => [account.id, account.name]));
  const types = { income: "Receita", expense: "Despesa", investment: "Investimento" };
  const lines = transactions.map((item) => [
    csvCell(formatDate(item.date)), csvCell(item.description), csvCell(item.category), csvCell(types[item.type]),
    csvCell(names.get(item.accountId)), signedValue(item).toFixed(2).replace(".", ","),
    csvCell(countsInBudget(item) ? "Sim" : "Não"), csvCell(item.note),
  ]);
  return toCsv(["Data", "Descrição", "Categoria", "Tipo", "Conta", "Valor", "Conta no orçamento", "Observação"], lines);
}

/** Média de gastos dos três últimos meses fechados que tiveram algum gasto. */
export function getMonthlyExpense(transactions) {
  const lastMonth = shiftMonth(getToday().slice(0, 7), -1);
  const months = monthlySeries(transactions, lastMonth, 3).filter((item) => item.expense > 0);
  return months.length > 0 ? roundMoney(months.reduce((total, item) => total + item.expense, 0) / months.length) : null;
}
