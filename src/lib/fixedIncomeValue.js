import { roundMoney } from "./finance.js";

const dayMs = 86400000;
const daysBetween = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / dayMs);

/** Identifica o título na tabela do Tesouro. O nome salvo leva o ano no fim: "Tesouro Selic 2029". */
export function getTreasuryTitle(item) {
  if (item.category !== "Tesouro Direto" || !item.maturityDate) return null;
  return item.name.trim().replace(/\s+\d{4}$/, "");
}

function getIpcaFactor(series, start, end) {
  const rates = new Map(series.map(([date, rate]) => [date.slice(0, 7), rate]));
  let factor = 1;
  let rate = 0;
  for (let month = start.slice(0, 7); month <= end.slice(0, 7);) {
    const [year, number] = month.split("-").map(Number);
    const first = `${month}-01`;
    const next = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
    // O mês ainda não divulgado repete o último índice conhecido.
    rate = rates.get(month) ?? rate;
    const days = daysBetween(start > first ? start : first, end < next ? end : next);
    factor *= (1 + rate / 100) ** (Math.max(days, 0) / daysBetween(first, next));
    month = next.slice(0, 7);
  }
  return factor;
}

/** Quanto a aplicação valeria hoje, já sem o imposto de renda. Devolve null quando não há como calcular. */
export function estimateFixedIncome(item, { cdi, ipca, treasury } = {}, today) {
  const start = item.purchaseDate;
  const end = item.maturityDate && item.maturityDate < today ? item.maturityDate : today;
  const invested = item.amountInvested;
  if (!start || start > end || !(invested > 0)) return null;
  const days = daysBetween(start, end);
  const extra = (1 + (item.annualRate || 0) / 100) ** (days / 365);
  let factor = null;

  if (item.category === "Tesouro Direto") {
    const title = getTreasuryTitle(item);
    // Quem paga juros semestrais devolve parte do ganho no caminho, e só o preço não mostra isso.
    if (!title || /juros semestrais/i.test(title)) return null;
    const price = treasury?.find((row) => row.title === title && row.maturity === item.maturityDate && row.date === start);
    factor = price ? price.now / price.buy : null;
  } else if (item.indexer === "Prefixado") {
    factor = item.annualRate > 0 ? extra : null;
  } else if (["CDI", "Selic"].includes(item.indexer) && cdi?.length) {
    const share = (item.indexPercent ?? 100) / 100;
    factor = cdi.reduce((total, [date, rate]) => (date >= start && date < end ? total * (1 + rate / 100 * share) : total), 1) * extra;
  } else if (item.indexer === "IPCA" && ipca?.length) {
    factor = getIpcaFactor(ipca, start, end) * extra;
  }
  if (!(factor > 0)) return null;

  const gain = invested * factor - invested;
  const tax = gain <= 0 || item.category === "LCI/LCA" ? 0 : days <= 180 ? 0.225 : days <= 360 ? 0.2 : days <= 720 ? 0.175 : 0.15;
  return roundMoney(invested + gain * (1 - tax));
}
