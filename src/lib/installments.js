import { roundMoney, shiftMonth } from "./finance.js";
import { findInstallmentRule, purchaseName } from "./ownership.js";

/** Compras parceladas dos cartões, da que termina primeiro para a última. Valores em reais. */
export function listInstallments(accounts, rules = []) {
  return accounts.flatMap((account) => (account.bankInfo?.installments ?? []).map((row) => {
    const left = row.count - row.number;
    const amount = row.amount / 100;
    const text = row.description?.trim() || row.counterpart || "Compra no cartão";
    const rule = findInstallmentRule(rules, { accountId: account.id, name: text, amount, count: row.count });
    return {
      key: `${account.id}-${row.id}`, name: row.description?.trim() || row.counterpart || "Compra parcelada",
      cardName: account.name, number: row.number, count: row.count, amount,
      own: rule ? Math.min(rule.own, amount) : amount, rule,
      target: { accountId: account.id, name: purchaseName(text), count: row.count, amount },
      total: roundMoney(row.amount * row.count / 100),
      // Inclui a parcela da fatura aberta, que ainda não foi paga.
      remaining: roundMoney(row.amount * (left + 1) / 100),
      lastMonth: account.bankInfo.due ? shiftMonth(account.bankInfo.due.slice(0, 7), left) : null,
    };
  })).sort((first, second) => (first.count - first.number) - (second.count - second.number) || second.amount - first.amount);
}
