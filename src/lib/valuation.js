import { getFixedIncomeTax } from "./calculators.js";

// Crescimento de longo prazo usado como teto: nenhuma empresa cresce acima da economia para sempre.
const longTermGrowth = 4.5;
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const clean = (value) => Number(value.toFixed(2));

export function shiftYear(date, amount) {
  const [year, month, day] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year + amount, month, 0)).getUTCDate();
  return `${year + amount}-${String(month).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/** Proventos pagos antes de um desdobramento, convertidos para a cota de hoje. */
export function adjustForSplits(dividends = [], splits = []) {
  return dividends.map((item) => ({
    ...item,
    amount: splits.reduce((amount, split) => (item.comDate < split.date ? amount / split.factor : amount), item.amount),
  }));
}

/** Parte do lucro distribuída em cada ano fechado, em %. Fica nula com prejuízo ou sem a quantidade de ações. */
export function getYearlyPayouts(years, dividends) {
  return years.map(({ year, profit, shares }) => {
    const perShare = dividends.filter((row) => row.comDate.startsWith(String(year))).reduce((total, row) => total + row.amount, 0);
    return { year, payout: shares && profit > 0 ? clean(perShare * shares / profit * 100) : null };
  });
}

/** Média dos últimos anos. Cada ano conta no máximo 100%: acima disso, a empresa distribuiu lucro antigo. */
export function getAveragePayout(years, dividends, count = 5) {
  const values = getYearlyPayouts(years.slice(-count), dividends).flatMap(({ payout }) => (payout === null ? [] : [Math.min(payout, 100)]));
  return values.length > 0 ? clean(values.reduce((total, value) => total + value, 0) / values.length) : null;
}

/** O que a empresa cresce só com o lucro que não distribui: ROE × (1 − payout). */
export function getExpectedGrowth(roe, payout) {
  return clean(clamp(roe * (1 - payout / 100), 0, 25));
}

/** Crescimento de cada ano, caindo aos poucos até o ritmo de longo prazo. */
export function getGrowthPath(first, count) {
  const floor = Math.min(first, longTermGrowth);
  const step = Math.max(0.5, (first - floor) / Math.max(count - 1, 1));
  const path = [first];
  while (path.length < count) {
    const previous = path.at(-1);
    // Na queda de meio ponto, arredonda para números cheios: 6,39 → 6,00 → 5,50.
    const next = step === 0.5 ? Math.ceil(previous * 2 - 1e-9) / 2 - 0.5 : first - step * path.length;
    path.push(clean(Math.max(next, floor)));
  }
  return path;
}

export const getTerminalGrowth = (path) => clean(clamp(path.at(-1), 0, longTermGrowth));

/** Lucros futuros trazidos a valor de hoje, mais o valor da empresa depois do último ano projetado. */
export function discountProfits({ lastYear, lastProfit, growths, discount, terminalGrowth, shares }) {
  let profit = lastProfit;
  const rows = growths.map((growth, index) => {
    profit *= 1 + growth / 100;
    return { year: lastYear + index + 1, growth, profit, present: profit / (1 + discount / 100) ** (index + 1) };
  });
  const projected = rows.reduce((total, row) => total + row.present, 0);
  const terminal = profit * (1 + terminalGrowth / 100) / ((discount - terminalGrowth) / 100) / (1 + discount / 100) ** growths.length;
  const total = projected + terminal;
  return { rows, projected, terminal, total, price: total / shares };
}

/** Rendimentos por mês da data-com nos últimos doze meses: mediana, último e total. */
export function summarizeIncome(dividends, today) {
  const start = shiftYear(today, -1);
  const months = new Map();
  for (const item of dividends) {
    if (item.comDate <= start || item.comDate > today) continue;
    const month = item.comDate.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + item.amount);
  }
  const values = [...months].sort(([first], [second]) => first.localeCompare(second)).map(([, value]) => value);
  if (values.length === 0) return null;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  const round = (value) => Number(value.toFixed(4));
  return {
    median: round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2),
    last: round(values.at(-1)), total: round(values.reduce((total, value) => total + value, 0)), count: values.length,
  };
}

/** Junta variações em % (diárias ou mensais) posteriores à data. */
export function compoundSince(series = [], start) {
  const rows = series.filter(([date]) => date > start);
  return rows.length > 0 ? (rows.reduce((total, [, value]) => total * (1 + value / 100), 1) - 1) * 100 : null;
}

/** Taxa ao ano depois do imposto, cobrado só no fim e sobre todo o ganho, inflação incluída. */
export function getNetRate({ rate, isReal, inflation, years }) {
  const nominal = isReal ? (1 + rate / 100) * (1 + inflation / 100) - 1 : rate / 100;
  const tax = getFixedIncomeTax(years * 365);
  const net = ((1 + nominal) ** years * (1 - tax) + tax) ** (1 / years) - 1;
  return { tax: tax * 100, net: (isReal ? (1 + net) / (1 + inflation / 100) - 1 : net) * 100 };
}

/** Modelo de Gordon: rendimento do próximo ano dividido pela taxa exigida menos o crescimento. */
export function getGordonPrice(yearlyIncome, required, growth) {
  return required > growth ? yearlyIncome * (1 + growth / 100) / ((required - growth) / 100) : null;
}

/** Títulos que servem de comparação: sem cupom e com pelo menos dois anos até o vencimento. */
export function listReferences(titles = [], today) {
  const names = { "Tesouro IPCA+": true, "Tesouro Prefixado": false };
  return titles.filter((item) => item.title in names && item.rate > 0 && item.maturity > shiftYear(today, 2))
    .map((item) => ({
      key: `${item.title}|${item.maturity}`, name: `${item.title} ${item.maturity.slice(0, 4)}`, isReal: names[item.title], rate: item.rate,
      years: (Date.parse(item.maturity) - Date.parse(today)) / (365.25 * 86400000),
    }))
    .sort((first, second) => Number(second.isReal) - Number(first.isReal) || first.years - second.years);
}

/** Data do balanço que já deveria estar publicado, pelos prazos da CVM. */
export function getExpectedBalance(today) {
  const year = Number(today.slice(0, 4));
  const day = today.slice(5);
  if (day > "11-15") return `${year}-09-30`;
  if (day > "08-15") return `${year}-06-30`;
  if (day > "05-15") return `${year}-03-31`;
  return day > "03-31" ? `${year - 1}-12-31` : `${year - 1}-09-30`;
}
