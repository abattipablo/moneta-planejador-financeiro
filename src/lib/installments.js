import { roundMoney, shiftMonth } from "./finance.js";

/** Compras parceladas dos cartões, da que termina primeiro para a última. Valores em reais. */
export function listInstallments(accounts) {
  return accounts.flatMap((account) => (account.bankInfo?.installments ?? []).map((row) => {
    const left = row.count - row.number;
    return {
      key: `${account.id}-${row.id}`, name: row.description?.trim() || row.counterpart || "Compra parcelada",
      cardName: account.name, number: row.number, count: row.count, amount: row.amount / 100,
      total: roundMoney(row.amount * row.count / 100),
      // Inclui a parcela da fatura aberta, que ainda não foi paga.
      remaining: roundMoney(row.amount * (left + 1) / 100),
      lastMonth: account.bankInfo.due ? shiftMonth(account.bankInfo.due.slice(0, 7), left) : null,
    };
  })).sort((first, second) => (first.count - first.number) - (second.count - second.number) || second.amount - first.amount);
}
