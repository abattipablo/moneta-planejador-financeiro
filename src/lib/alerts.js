import { getMonthBudgets } from "./budgets.js";
import { digestKinds } from "./digests.js";
import { addDays, CARD_TYPE, expensesByCategory, formatDate, formatMoney, getCardBill } from "./finance.js";

export const alertKinds = [
  { key: "targets", label: "Preço-alvo", description: "Quando um ativo chega no seu preço-alvo ou fica abaixo dele." },
  { key: "dividends", label: "Proventos", description: "Quando um ativo seu anuncia provento e no dia em que ele deve cair." },
  { key: "bills", label: "Faturas", description: "Três dias antes do vencimento e no próprio dia." },
  { key: "budgets", label: "Orçamentos", description: "Ao passar de 80% e de 100% do limite da categoria." },
];

/** Tudo vem ligado. Só o que a pessoa desligou fica como falso. */
export const readAlertSettings = (saved) => Object.fromEntries([...alertKinds, ...digestKinds].map(({ key }) => [key, saved?.[key] !== false]));

const shortDate = (date) => formatDate(date, { day: "2-digit", month: "2-digit" });
const targetKey = (ticker, price) => `target:${ticker}:${price}`;

/**
 * Tudo o que merece aviso agora. Cada item tem uma chave: o que já foi avisado não repete.
 * `rearmed` são os alvos que voltaram a ficar longe e podem avisar de novo no futuro.
 * @param {Record<string, any>} data
 */
export function findAlerts({ today, targets = {}, prices = {}, dividends = [], accounts = [], budgets = [], budgetMonth = null, transactions = [] }) {
  const alerts = [];
  const rearmed = [];
  for (const [ticker, target] of Object.entries(targets)) {
    const price = prices[ticker];
    if (!(price > 0)) continue;
    // A folga de 2% evita vários avisos quando o preço oscila em cima do alvo.
    if (price > target.price * 1.02) rearmed.push(targetKey(ticker, target.price));
    if (price <= target.price) alerts.push({
      kind: "targets", key: targetKey(ticker, target.price), page: "Investimentos",
      title: `${ticker} chegou no seu preço-alvo`, body: `Está em ${formatMoney(price)}. Seu alvo é ${formatMoney(target.price)}.`,
      short: `${ticker} ${formatMoney(price)}`,
    });
  }

  for (const item of dividends) {
    if (item.source !== "market" || item.isEstimatedDate) continue;
    if (item.paymentDate === today) alerts.push({
      kind: "dividends", group: "paid", key: `paid:${item.id}`, page: "Investimentos",
      title: `Hoje deve cair provento de ${item.assetLabel}`, body: `Previsão de ${formatMoney(item.amount)}.`,
      short: `${item.assetLabel} ${formatMoney(item.amount)}`,
    });
    if (item.paymentDate > today) alerts.push({
      kind: "dividends", group: "announced", key: `announced:${item.id}`, page: "Investimentos",
      title: `${item.assetLabel} anunciou provento`,
      body: `${formatMoney(item.amount)} em ${shortDate(item.paymentDate)}. Data-com: ${shortDate(item.comDate)}.`,
      short: `${item.assetLabel} ${formatMoney(item.amount)} em ${shortDate(item.paymentDate)}`,
    });
  }

  for (const account of accounts) {
    const bill = account.type === CARD_TYPE ? getCardBill(account, today) : null;
    if (!bill?.due || bill.due > addDays(today, 3) || !(bill.amount > 0)) continue;
    const isToday = bill.due === today;
    alerts.push({
      kind: "bills", key: `bill:${account.id}:${bill.due}:${isToday ? "today" : "soon"}`, page: "Contas",
      title: isToday ? `A fatura ${account.name} vence hoje` : `A fatura ${account.name} vence em ${shortDate(bill.due)}`,
      body: `${bill.estimated ? "Valor parcial" : "Valor"}: ${formatMoney(bill.amount)}.`,
      short: `${account.name} ${formatMoney(bill.amount)}`,
    });
  }

  const month = today.slice(0, 7);
  const spent = new Map(expensesByCategory(transactions.filter((item) => item.date?.startsWith(month) && item.date <= today))
    .map((item) => [item.category, item.total]));
  for (const budget of getMonthBudgets(budgets, month, budgetMonth)) {
    const share = (spent.get(budget.category) ?? 0) / budget.limitAmount;
    if (!(share >= 0.8)) continue;
    alerts.push({
      kind: "budgets", key: `budget:${month}:${budget.category}:${share >= 1 ? 100 : 80}`, page: "Orçamentos",
      title: share > 1 ? `Orçamento de ${budget.category} estourou` : `${budget.category}: ${Math.floor(share * 100)}% do orçamento`,
      body: `Você gastou ${formatMoney(spent.get(budget.category))} de ${formatMoney(budget.limitAmount)}.`,
      short: `${budget.category} ${Math.floor(share * 100)}%`,
    });
  }
  return { alerts, rearmed };
}

const groupTitles = {
  targets: (count) => `${count} ativos no seu preço-alvo`, paid: (count) => `Hoje devem cair ${count} proventos`,
  announced: (count) => `${count} proventos anunciados`, bills: (count) => `${count} faturas vencendo`,
  budgets: (count) => `${count} orçamentos perto do limite`,
};

/** Junta avisos do mesmo assunto em uma notificação só. */
export function groupAlerts(alerts) {
  const groups = new Map();
  for (const item of alerts) {
    const name = item.group ?? item.kind;
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups].map(([name, items]) => {
    const { body, page, title } = items[0];
    const keys = items.map((item) => item.key);
    if (items.length === 1) return { keys, title, body, page, tag: keys[0] };
    const rest = items.length - 5;
    return {
      keys, page, tag: `${name}:${keys[0]}`, title: groupTitles[name](items.length),
      body: items.slice(0, 5).map((item) => item.short).join(" · ") + (rest > 0 ? ` e mais ${rest}` : ""),
    };
  });
}
