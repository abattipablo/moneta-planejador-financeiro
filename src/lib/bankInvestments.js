import { guessType, isSubscriptionRight, readTicker } from "./b3Import.js";
import { normalizeText, roundMoney } from "./finance.js";

/** Marca que este navegador já importou do banco e deve manter os valores em dia. */
export const bankInvestmentsKey = "moneta-bank-investments";

const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? "");
const variableTypes = { STOCK: "Ações", REAL_ESTATE_FUND: "Fundos imobiliários", ETF: "ETFs", ETF_FUND: "ETFs" };
const fixedCategories = { TREASURY: "Tesouro Direto", CDB: "CDB", LCI: "LCI/LCA", LCA: "LCI/LCA", DEBENTURES: "Debênture" };

function readFixed(item, today) {
  const name = normalizeText(item.name);
  const rate = normalizeText(item.rateType);
  const invested = Number(item.invested);
  return {
    isBank: true,
    name: item.name.slice(0, 120),
    category: fixedCategories[item.subtype] ?? "Outro",
    issuer: item.issuer || (item.subtype === "TREASURY" ? "Tesouro Nacional" : "Não informado"),
    indexer: ["cdi", "di"].includes(rate) ? "CDI"
      : rate === "selic" || (item.subtype === "TREASURY" && /selic/.test(name)) ? "Selic"
        : rate === "ipca" || (item.subtype === "TREASURY" && /ipca/.test(name)) ? "IPCA"
          : !rate && item.type === "FIXED_INCOME" && item.fixedAnnualRate ? "Prefixado" : "Outro",
    annualRate: item.fixedAnnualRate ?? 0,
    amountInvested: invested >= 0.01 ? roundMoney(invested) : null,
    currentAmount: roundMoney(item.net ?? item.gross),
    // Só em renda fixa e COE a emissão é a data em que você aplicou.
    purchaseDate: ["FIXED_INCOME", "COE"].includes(item.type) && isDate(item.issueDate) && item.issueDate <= today
      ? item.issueDate : today,
    maturityDate: isDate(item.dueDate) ? item.dueDate : null,
  };
}

/** Converte os investimentos da API do Pocket para o mesmo formato lido dos arquivos da B3. */
export function readBankInvestments(feed, today) {
  if (!Array.isArray(feed?.investments)) {
    throw new Error("A função bank-feed publicada no Supabase é antiga. Publique de novo para trazer investimentos.");
  }
  const result = {
    trades: [], payments: [], positions: [], fixedIncome: [], events: [], skipped: 0,
    names: new Map(), kinds: new Set(["bank"]),
    count: 0, total: 0, failed: [], unsupported: [], rights: [], unavailable: feed.unavailable ?? 0,
  };
  for (const item of feed.investments) {
    const amount = item.net ?? item.gross;
    if (typeof item.name !== "string" || !(amount > 0)) continue;
    const isListed = item.type === "EQUITY" || item.type === "ETF" || item.subtype === "ETF_FUND";
    const ticker = isListed ? readTicker(item.code) ?? readTicker(item.name) : null;
    const isForeign = Boolean(item.currency) && item.currency !== "BRL";
    if (isForeign || ["OPTION", "DERIVATIVES"].includes(item.subtype) || (isListed && !(ticker && item.quantity > 0))) {
      result.unsupported.push(item.name);
      continue;
    }
    if (isSubscriptionRight(ticker)) {
      result.rights.push(ticker);
      continue;
    }
    result.count += 1;
    result.total = roundMoney(result.total + amount);
    if (!isListed) {
      result.fixedIncome.push(readFixed(item, today));
      continue;
    }
    // Sem o histórico, as compras chegariam depois e somariam de novo.
    if (item.historyUnavailable) {
      if (!result.failed.includes(ticker)) result.failed.push(ticker);
      continue;
    }
    const informed = variableTypes[item.subtype] ?? (item.type === "ETF" ? "ETFs" : "Outros");
    // Algumas corretoras informam ETF e fundo imobiliário como ação.
    const type = informed === "Ações" ? guessType(ticker, `${item.name} ${item.issuer ?? ""}`) : informed;
    if (readTicker(item.name) !== ticker) result.names.set(ticker, item.name);
    else if (item.issuer) result.names.set(ticker, item.issuer);
    result.positions.push({
      ticker, type, quantity: item.quantity,
      price: item.price ?? (item.gross ? item.gross / item.quantity : null),
      averagePrice: item.invested > 0 ? item.invested / item.quantity : null,
    });
    for (const trade of item.trades ?? []) {
      if (!isDate(trade.date) || trade.date > today || !(trade.quantity > 0) || !(trade.price > 0)) continue;
      result.trades.push({ ticker, type, date: trade.date, operationType: trade.side, quantity: trade.quantity, price: trade.price });
    }
    for (const payment of item.payments ?? []) {
      if (!isDate(payment.date) || !(payment.amount >= 0.01)) continue;
      result.payments.push({
        assetLabel: ticker, paymentDate: payment.date,
        status: payment.date > today ? "announced" : "received", amount: roundMoney(payment.amount),
      });
    }
  }
  // O mesmo papel em duas corretoras: se uma falhou, a soma ficaria incompleta.
  const isRead = (item) => !result.failed.includes(item.ticker ?? item.assetLabel);
  for (const key of ["positions", "trades", "payments"]) result[key] = result[key].filter(isRead);
  return result;
}
