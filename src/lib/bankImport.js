import { classify, classifyWithHistory, learnCategories } from "./categorize.js";
import { getAccountBalance, roundMoney } from "./finance.js";

const isCents = (value) => Number.isSafeInteger(value) && value > 0;
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? "");

function readTransactions(rows) {
  if (!Array.isArray(rows)) throw new Error("O banco enviou dados em um formato inesperado.");
  return rows.filter((row) => (
    typeof row?.id === "string" && isDate(row.date) && isCents(row.amount) && ["income", "purchase"].includes(row.direction)
  ));
}

function readInstallments(rows) {
  return rows.filter((row) => typeof row?.id === "string" && isCents(row.amount) &&
    Number.isInteger(row.number) && Number.isInteger(row.count) && row.number >= 1 && row.count >= 2 && row.number <= row.count);
}

/** Confere a resposta da API do Moneta Pocket. Os valores chegam em centavos. */
export function readBankFeed(feed) {
  if (!Array.isArray(feed?.accounts)) throw new Error("O banco enviou dados em um formato inesperado.");
  return [
    ...feed.accounts.map((account) => ({
      id: account.id, name: account.name, kind: "bank",
      balance: Number.isSafeInteger(account.balance) ? account.balance / 100 : null,
      info: null, transactions: readTransactions(account.transactions),
    })),
    ...(feed.cards ?? []).map(({ installments, pending, transactions, ...card }) => ({
      id: card.id, name: card.name, kind: "card", balance: null,
      info: {
        bills: card.bills ?? [], due: card.due ?? null, estimatedOpen: card.estimatedOpen ?? null,
        last4: card.last4 ?? null, limit: card.limit ?? null, unavailable: Boolean(card.unavailable),
        // API antiga não envia a lista: null separa "não sei" de "nenhuma pendente".
        pending: Array.isArray(pending) ? readTransactions(pending) : null,
        installments: Array.isArray(installments) ? readInstallments(installments) : null,
      },
      transactions: readTransactions(transactions),
    })),
  ];
}

function getEntry(row, kind, learned) {
  const type = row.direction === "income" ? "income" : "expense";
  if (row.classification === "bill") return { category: "Pagamento de fatura", type, classification: "bill" };
  if (row.classification === "transfer") return { category: "Transferência", type, classification: "transfer" };
  const automatic = classify(row);
  // Aplicação e resgate são definidos pelo extrato, não pelo histórico. No cartão, tudo é compra.
  if (kind === "bank" && (automatic.type === "investment" || automatic.classification === "transfer")) return automatic;
  const entry = classifyWithHistory(row, learned);
  return entry.type === type && entry.classification === "ordinary"
    ? entry
    : { category: "Outros", type, classification: "ordinary" };
}

/**
 * Compara o extrato com o que já existe. Devolve o que inserir e quais lançamentos
 * digitados à mão são a mesma movimentação e devem só receber o identificador do banco.
 */
export function planBankImport(sources, accounts, transactions) {
  const accountByBank = new Map(accounts.filter((item) => item.bankId).map((item) => [item.bankId, item]));
  const known = new Set(transactions.map((item) => item.externalId).filter(Boolean));
  const manual = transactions.filter((item) => !item.externalId);
  const learned = learnCategories(transactions);
  const inserts = [];
  const matches = [];

  for (const source of sources) {
    const account = accountByBank.get(source.id);
    if (!account) continue;
    for (const row of source.transactions) {
      if (known.has(row.id)) continue;
      known.add(row.id);
      const { category, type, classification } = getEntry(row, source.kind, learned);
      const details = {
        external_id: row.id, classification, method: row.method ?? null, counterpart: row.counterpart ?? null,
      };
      const value = row.amount / 100;
      const candidates = manual.filter((item) => (
        item.accountId === account.id && item.date === row.date && item.value === value &&
        (item.type === "income") === (type === "income")
      ));
      if (candidates.length === 1) {
        manual.splice(manual.indexOf(candidates[0]), 1);
        matches.push({ id: candidates[0].id, values: details });
        continue;
      }
      inserts.push({
        ...details, account_id: account.id, type, value, date: row.date, note: null,
        description: row.description?.trim() || row.counterpart || "Movimentação bancária",
        category,
      });
    }
  }
  return { inserts, matches };
}

/**
 * Compras do cartão que o banco ainda não confirmou. Elas não são gravadas como lançamento:
 * a lista é trocada inteira a cada atualização, então somem sozinhas quando a compra confirmada chega.
 */
export function getPendingTransactions(accounts, transactions) {
  const known = new Set(transactions.map((item) => item.externalId).filter(Boolean));
  const manual = transactions.filter((item) => !item.externalId);
  const learned = learnCategories(transactions);
  return accounts.flatMap((account) => (account.bankInfo?.pending ?? []).flatMap((row) => {
    const value = row.amount / 100;
    if (known.has(row.id)) return [];
    const typed = manual.findIndex((item) => item.accountId === account.id && item.date === row.date && item.value === value && item.type === "expense");
    if (typed >= 0) {
      manual.splice(typed, 1);
      return [];
    }
    const { category, type, classification } = getEntry(row, "card", learned);
    return [{
      id: `pending-${row.id}`, externalId: row.id, isPending: true, accountId: account.id, category, type, classification, value,
      date: row.date, description: row.description?.trim() || row.counterpart || "Compra no cartão",
      counterpart: row.counterpart ?? null, method: row.method ?? null, ignored: false, note: null,
    }];
  }));
}

/** Saldo inicial que faz o saldo do Moneta fechar com o saldo do banco hoje. */
export function getOpeningBalance(account, bankBalance, transactions, today) {
  return roundMoney(bankBalance - getAccountBalance({ ...account, openingBalance: 0 }, transactions, today));
}
