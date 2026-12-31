import { getPendingTransactions } from "./bankImport.js";
import { addDays, normalizeText, roundMoney } from "./finance.js";

const cents = (value) => Math.round(value * 100);
const daysApart = (first, second) => Math.round((Date.parse(second) - Date.parse(first)) / 86400000);
const isOrdinary = (item) => (item.classification ?? "ordinary") === "ordinary";

/** O que a pessoa marcou, guardado no perfil. Ignora o que estiver fora do formato. */
export function readSharing(saved) {
  const list = (value) => (Array.isArray(value) ? value : []);
  return {
    people: list(saved?.people).filter((item) => typeof item?.key === "string"),
    dismissed: list(saved?.dismissed),
    mine: list(saved?.mine),
    installments: list(saved?.installments).filter((item) => typeof item?.name === "string" && item.own >= 0 && item.amount > 0),
  };
}

/** Acerta o que o banco descreve mal: título comprado não é gasto, salário é receita e dinheiro entre as próprias contas não é. */
export function correctBankRows(transactions) {
  const outgoing = transactions.filter((item) => item.type === "expense" && item.classification === "transfer");
  const incoming = transactions.filter((item) => item.type === "income" && item.classification === "transfer");
  const used = new Set();
  const takePair = (item) => {
    const pair = outgoing.find((other) => (
      !used.has(other.id) && other.accountId !== item.accountId && other.date === item.date && cents(other.value) === cents(item.value)
    ));
    if (pair) used.add(pair.id);
    return Boolean(pair);
  };
  const paired = new Set(incoming.filter(takePair).map((item) => item.id));

  // Pix devolvido pela mesma pessoa ou loja, com o mesmo valor: a compra não aconteceu.
  const refunds = new Map();
  for (const item of transactions) {
    const name = item.type === "income" && isOrdinary(item) && normalizeText(item.description).match(/^pix devolvido (?:de |por )?(.+)$/)?.[1];
    if (!name) continue;
    const purchase = transactions.find((other) => (
      other.type === "expense" && isOrdinary(other) && !refunds.has(other.id) && cents(other.value) === cents(item.value) &&
      daysApart(other.date, item.date) >= 0 && daysApart(other.date, item.date) <= 60 && normalizeText(other.description).includes(name)
    ));
    if (!purchase) continue;
    refunds.set(purchase.id, { ownValue: 0, paidBackBy: "devolução" });
    refunds.set(item.id, { classification: "payback", unmatched: 0 });
  }

  return transactions.map((item) => {
    if (!item.externalId) return item;
    if (refunds.has(item.id)) return { ...item, ...refunds.get(item.id) };
    const text = normalizeText(item.description);
    if (item.type === "expense" && isOrdinary(item) && ["Compras", "Outros"].includes(item.category) && /^(compra|aplicacao) (cdb|rdb|lci|lca|cri|cra|debenture|tesouro)\b/.test(text)) {
      return { ...item, type: "investment", category: "Investimentos" };
    }
    // O salário trazido de outro banco por portabilidade chega com o CPF da própria pessoa.
    if (item.type === "income" && item.classification === "transfer" && /\bsalario\b/.test(text) && !paired.has(item.id)) {
      return { ...item, classification: "ordinary", category: "Salário" };
    }
    if (item.type === "income" && isOrdinary(item) && /^(ted\b|transferencia recebida da conta)/.test(text) && takePair(item)) {
      return { ...item, classification: "transfer", category: "Transferência" };
    }
    return item;
  });
}

/** Nome da compra sem o número da parcela que alguns bancos põem no fim. */
export const purchaseName = (name) => normalizeText(name).replace(/[\s(-]*\d{1,2}\s*\/\s*\d{1,2}\)?$/, "");

/** A regra de uma compra parcelada vale para as parcelas da mesma conta, com nome e valor parecidos. */
export function findInstallmentRule(rules, { accountId, name, amount, count = null }) {
  const text = purchaseName(name);
  return rules.find((rule) => (
    rule.accountId === accountId && (count === null || rule.count === count) &&
    Math.abs(rule.amount - amount) <= Math.max(0.05, rule.amount * 0.02) &&
    (rule.name === text || (Math.min(rule.name.length, text.length) >= 5 && (rule.name.startsWith(text) || text.startsWith(rule.name))))
  )) ?? null;
}

const senderName = (item) => String(item.counterpart || item.description || "")
  .replace(/^\s*(?:recebimento de pix qr code|pix recebido|transfer[eê]ncia recebida)\s*[|:-]?\s*(?:de\s+)?/i, "").trim();
const isReceived = (item) => item.type === "income" && isOrdinary(item) && item.category === "Pix e transferências" &&
  (item.method === "pix" || /\bpix\b|transferencia recebida/.test(normalizeText(item.description)));

/** Quem mandou Pix mais de uma vez nos últimos meses. São os candidatos a "me paga de volta". */
export function findPayers(transactions, today) {
  const start = addDays(today, -120);
  const payers = new Map();
  for (const item of transactions) {
    if (!(item.classification === "payback" || isReceived(item)) || item.date < start || item.date > today) continue;
    const name = senderName(item);
    const key = normalizeText(name);
    if (key.length < 3 || /^transferencia|\bconta digital\b|\b(ltda|s\/?a|eireli|mei|servicos|industria\w*|comercio|instituicao|banco)\b/.test(key)) continue;
    const payer = payers.get(key) ?? { key, name, count: 0, total: 0 };
    payers.set(key, { ...payer, count: payer.count + 1, total: roundMoney(payer.total + item.value) });
  }
  return [...payers.values()].filter((item) => item.count > 1).sort((first, second) => second.total - first.total);
}

/** Quem já pagou exatamente o valor de uma compra vem marcado na sugestão. */
export function guessPayers(transactions, payers) {
  return payers.filter((payer) => applySharing(transactions, { people: [payer] }).some((item) => item.paidBackBy === payer.name)).map((item) => item.key);
}

/**
 * Separa o que é de outras pessoas. Cada gasto ganha `ownValue`, a parte que é da pessoa, e cada
 * Pix de volta sai das receitas. O que não bate com nenhuma compra fica em `unmatched` e desconta do total.
 */
export function applySharing(transactions, saved) {
  const { installments, mine, people } = readSharing(saved);
  if (people.length === 0 && installments.length === 0) return transactions;
  const payers = new Map(people.map((item) => [item.key, item.name]));
  const changes = new Map();
  const kept = new Set(mine);

  // Partes de outras pessoas já marcadas, que os Pix de volta ainda podem quitar.
  const shares = [];
  for (const item of transactions) {
    if (item.type !== "expense" || !isOrdinary(item) || item.ownValue === 0) continue;
    const rule = findInstallmentRule(installments, { accountId: item.accountId, name: item.description, amount: item.value });
    if (!rule) continue;
    const own = Math.min(rule.own, item.value);
    changes.set(item.id, { ownValue: own });
    if (own < item.value) shares.push({ date: item.date, left: roundMoney(item.value - own) });
  }

  const paybacks = transactions.filter((item) => isReceived(item) && !item.ignored && payers.has(normalizeText(senderName(item))))
    .sort((first, second) => first.date.localeCompare(second.date));
  const purchases = transactions.filter((item) => item.type === "expense" && isOrdinary(item) && item.ownValue === undefined && !changes.has(item.id) && !kept.has(item.id));
  // As pessoas costumam arredondar para cima: R$ 58,77 volta como R$ 59.
  const pairs = paybacks.flatMap((payback) => purchases.flatMap((purchase) => {
    const extra = payback.value - purchase.value;
    const days = daysApart(purchase.date, payback.date);
    return extra > -0.36 && extra < 0.995 && days >= -5 && days <= 20
      ? [{ payback, purchase, score: Math.abs(extra) + Math.abs(days) * 0.05 }] : [];
  })).sort((first, second) => first.score - second.score);
  const settled = new Set();

  for (const payback of paybacks) {
    const share = shares.find((item) => {
      const days = daysApart(item.date, payback.date);
      return days >= -5 && days <= 45 && Math.abs(item.left - payback.value) < 1 && item.left > 0;
    });
    if (!share) continue;
    share.left = 0;
    settled.add(payback.id);
    changes.set(payback.id, { classification: "payback", unmatched: 0 });
  }
  for (const { payback, purchase } of pairs) {
    if (settled.has(payback.id) || changes.has(purchase.id)) continue;
    settled.add(payback.id);
    changes.set(payback.id, { classification: "payback", unmatched: 0 });
    changes.set(purchase.id, { ownValue: 0, paidBackBy: payers.get(normalizeText(senderName(payback))) });
  }
  for (const payback of paybacks) {
    if (settled.has(payback.id)) continue;
    let left = payback.value;
    for (const share of shares) {
      const days = daysApart(share.date, payback.date);
      if (days < -5 || days > 45) continue;
      const paid = Math.min(share.left, left);
      share.left = roundMoney(share.left - paid);
      left = roundMoney(left - paid);
    }
    changes.set(payback.id, { classification: "payback", unmatched: left });
  }
  return transactions.map((item) => (changes.has(item.id) ? { ...item, ...changes.get(item.id) } : item));
}

/** Os lançamentos como todas as telas e resumos devem somar: com as pendentes, os acertos do banco e a parte de cada um. */
export function prepareTransactions(accounts, transactions, sharing) {
  const byDate = (first, second) => (second.date ?? "").localeCompare(first.date ?? "");
  // A ordem decide empates na categoria e na devolução, então precisa ser a mesma no app e no servidor.
  const saved = [...transactions].sort(byDate);
  return applySharing(correctBankRows([...getPendingTransactions(accounts, saved), ...saved].sort(byDate)), sharing);
}
