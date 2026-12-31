import { roundMoney } from "./finance.js";
import { getVariableClass } from "./investmentPortfolio.js";

const monthOffset = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const monthKey = (offset) => `${Math.floor(offset / 12)}-${String(offset % 12 + 1).padStart(2, "0")}`;

/** Marcas redondas para o eixo, sempre cobrindo do menor ao maior valor. */
export function getTicks(min, max, count = 4) {
  const span = max - min || Math.abs(max) || 1;
  const rough = span / count;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * unit >= rough * 0.999) * unit;
  const first = Math.floor(min / step + 1e-9);
  const last = Math.max(Math.ceil(max / step - 1e-9), first + 1);
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(12)));
}

/** Os maiores itens aparecem um a um e o resto vira uma fatia só. */
export function buildSlices(items, limit = 6) {
  const visible = items.filter((item) => item.value > 0).sort((first, second) => second.value - first.value);
  if (visible.length <= limit + 1) return visible;
  const rest = visible.slice(limit);
  return [...visible.slice(0, limit), {
    key: "rest", label: `Outros ${rest.length} ativos`,
    value: rest.reduce((total, item) => total + item.value, 0),
    share: rest.reduce((total, item) => total + (item.share ?? 0), 0),
  }];
}

/** Recorta a carteira em uma classe, para usar as mesmas contas da carteira inteira. */
export function filterByClass({ classKey, groups, positions, fixedIncomeInvestments, payments }) {
  if (classKey === "all") return { positions, fixedIncomeInvestments, payments };
  const ownPositions = positions.filter((position) => getVariableClass(position.type) === classKey);
  const ownFixed = groups.find((group) => group.key === classKey)?.fixedIncomeInvestments ?? [];
  const labels = new Set([...ownPositions.map((item) => item.ticker), ...ownFixed.map((item) => item.name)]);
  return {
    positions: ownPositions, fixedIncomeInvestments: ownFixed,
    payments: payments.filter((payment) => labels.has(payment.assetLabel)),
  };
}

/** Primeiro mês mostrado em cada período dos proventos. Sem limite no futuro, para incluir o que falta receber. */
export function getIncomeStart(range, today) {
  if (range === "12") return monthKey(monthOffset(today) - 11);
  if (range === "year") return `${today.slice(0, 4)}-01`;
  return "";
}

/** Soma dos proventos por mês ou por ano, com os meses vazios no meio. */
export function buildIncomeBars(payments, today, { mode = "month", range = "12" } = {}) {
  const start = getIncomeStart(range, today);
  const bars = new Map();
  for (const { amount, paymentDate, status } of payments) {
    const month = paymentDate.slice(0, 7);
    const isReceived = status === "received" && paymentDate <= today;
    if (month < start || (!isReceived && status !== "announced")) continue;
    const key = mode === "year" ? month.slice(0, 4) : month;
    const bar = bars.get(key) ?? { key, received: 0, announced: 0 };
    bar[isReceived ? "received" : "announced"] += amount;
    bars.set(key, bar);
  }
  if (bars.size === 0) return [];
  const keys = [...bars.keys()].sort();
  const current = mode === "year" ? today.slice(0, 4) : today.slice(0, 7);
  const first = mode === "month" && start ? start : keys[0];
  const last = keys.at(-1) > current ? keys.at(-1) : current;
  const filled = [];
  if (mode === "year") {
    for (let year = Number(first); year <= Number(last); year += 1) filled.push(String(year));
  } else {
    for (let offset = monthOffset(first); offset <= monthOffset(last); offset += 1) filled.push(monthKey(offset));
  }
  return filled.map((key) => ({
    key, received: roundMoney(bars.get(key)?.received ?? 0), announced: roundMoney(bars.get(key)?.announced ?? 0),
  }));
}

/**
 * Retorno acumulado da carteira e das referências, todos saindo de zero no mesmo mês.
 * Se faltar um mês em uma referência, a linha dela para ali em vez de ser completada.
 */
export function buildComparison(rows, series, keys, limit) {
  const months = rows.slice(0, limit).reverse();
  if (months.length === 0) return { labels: [], lines: {} };
  const labels = [monthKey(monthOffset(months[0].end) - 1), ...months.map((row) => row.end.slice(0, 7))];
  const accumulate = (values) => {
    let total = 1;
    return [0, ...values.map((value) => {
      total = total === null || !Number.isFinite(value) ? null : total * (1 + value);
      return total === null ? null : total - 1;
    })];
  };
  return {
    labels,
    lines: {
      // Mês sem dinheiro aplicado não muda o acumulado, como no cálculo da carteira.
      portfolio: accumulate(months.map((row) => row.monthly ?? 0)),
      ...Object.fromEntries(keys.map((key) => [key, accumulate(months.map((row) => series?.[key]?.[row.end.slice(0, 7)]))])),
    },
  };
}
