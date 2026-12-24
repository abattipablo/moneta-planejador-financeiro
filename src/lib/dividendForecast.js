import { roundMoney } from "./finance.js";

const dayMs = 86400000;
const daysApart = (first, second) => Math.round((Date.parse(first) - Date.parse(second)) / dayMs);
const addDays = (date, days) => new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
// Usado só quando nem a fonte nem os pagamentos já recebidos dizem quanto tempo o ativo leva para pagar.
const defaultDelay = { "Ações": 45 };

function getDelay(investment, events, payments) {
  const delays = events.flatMap((event) => {
    const paid = payments.map((payment) => daysApart(payment.paymentDate, event.comDate)).filter((days) => days > 0 && days <= 27);
    return paid.length ? [Math.min(...paid)] : [];
  }).sort((first, second) => first - second);
  return delays.length ? delays[Math.floor(delays.length / 2)] : defaultDelay[investment.type] ?? 14;
}

/**
 * Cruza os proventos anunciados com a quantidade que havia na data-com.
 * O que o banco já registrou vale mais: substitui o cálculo correspondente.
 */
export function buildDividends({ investments, operations, assets, payments, today }) {
  const calculated = [];
  const saved = payments.map((payment) => ({ ...payment, source: "saved", isExpected: payment.status === "announced" }));

  for (const investment of investments) {
    const events = assets?.[investment.ticker]?.dividends ?? [];
    if (events.length === 0) continue;
    const trades = operations.filter((operation) => operation.investmentId === investment.id);
    const own = saved.filter((payment) => payment.assetLabel === investment.ticker);
    const delay = getDelay(investment, events, own);
    const byPayment = new Map();

    for (const event of events) {
      const quantity = Number(trades.filter((trade) => trade.operationDate <= event.comDate)
        .reduce((total, trade) => total + (trade.operationType === "buy" ? trade.quantity : -trade.quantity), 0).toFixed(8));
      if (!(quantity > 0)) continue;
      const paymentDate = event.payDate ?? addDays(event.comDate, delay);
      // JCP chega com imposto retido: 15% até 2025 e 17,5% desde 2026, pela data do pagamento.
      const tax = event.kind === "JCP" ? (paymentDate >= "2026-01-01" ? 0.175 : 0.15) : 0;
      const key = `${event.comDate}|${paymentDate}`;
      const entry = byPayment.get(key) ?? {
        id: `${investment.ticker}|${key}`, assetLabel: investment.ticker, investmentId: investment.id, source: "market",
        comDate: event.comDate, paymentDate, isEstimatedDate: !event.payDate, isProjected: event.comDate >= today,
        eligibleQuantity: quantity, amountPerUnit: 0, amount: 0, grossAmount: 0, kinds: [],
      };
      entry.amountPerUnit += event.amount;
      entry.grossAmount += quantity * event.amount;
      entry.amount += quantity * event.amount * (1 - tax);
      if (event.kind && !entry.kinds.includes(event.kind)) entry.kinds.push(event.kind);
      byPayment.set(key, entry);
    }

    // O banco pode lançar em linhas separadas o que saiu no mesmo dia.
    const received = new Map();
    for (const payment of own) received.set(payment.paymentDate, (received.get(payment.paymentDate) ?? 0) + payment.amount);
    const entries = [...byPayment.values()];
    const pairs = entries.flatMap((entry) => [...received].flatMap(([date, amount]) => {
      const distance = Math.abs(daysApart(date, entry.paymentDate));
      const isSameValue = amount >= entry.amount * 0.8 && amount <= entry.amount * 1.03;
      const isMatch = date > entry.comDate && (distance <= (entry.isEstimatedDate ? 12 : 5) ||
        (entry.isEstimatedDate && isSameValue && daysApart(date, entry.comDate) <= 370));
      return isMatch ? [{ entry, date, score: distance + (isSameValue ? 0 : 400) }] : [];
    })).sort((first, second) => first.score - second.score);
    const covered = new Set();
    const used = new Set();
    for (const { entry, date } of pairs) {
      if (covered.has(entry) || used.has(date)) continue;
      covered.add(entry);
      used.add(date);
    }
    // Dois proventos pagos no mesmo dia viram um só recebimento.
    for (const { entry, date } of pairs) {
      if (!entry.isEstimatedDate && [...covered].some((item) => !item.isEstimatedDate && item.paymentDate === entry.paymentDate) && used.has(date)) covered.add(entry);
    }
    for (const entry of entries) {
      if (covered.has(entry)) continue;
      const amount = roundMoney(entry.amount);
      if (amount < 0.01) continue;
      const isExpected = entry.paymentDate > today;
      calculated.push({ ...entry, amount, isExpected, status: isExpected ? "announced" : "received" });
    }
  }
  return [...calculated, ...saved].sort((first, second) => second.paymentDate.localeCompare(first.paymentDate));
}

/** Renda provável em 12 meses: repete o que cada ativo pagou por cota no último ano, com a quantidade de hoje. */
export function projectYearlyIncome({ positions, assets, today }) {
  const start = addDays(today, -365);
  return roundMoney(positions.reduce((total, position) => {
    if (!(position.totalQuantity > 0)) return total;
    const perUnit = (assets?.[position.ticker]?.dividends ?? [])
      .filter((event) => event.comDate > start && event.comDate <= today)
      .reduce((sum, event) => sum + event.amount * (event.kind === "JCP" ? 0.825 : 1), 0);
    return total + perUnit * position.totalQuantity;
  }, 0));
}
