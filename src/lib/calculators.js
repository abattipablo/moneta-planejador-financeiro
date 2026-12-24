import { roundMoney } from "./finance.js";

const maxMonths = 1200;
export const toMonthlyRate = (annual) => (1 + annual / 100) ** (1 / 12) - 1;
export const toAnnualRate = (monthly) => ((1 + monthly / 100) ** 12 - 1) * 100;

/** Juros compostos com depósito no fim de cada mês. */
export function growSavings({ initial, monthly, rate, months }) {
  let total = initial;
  const years = [];
  for (let month = 1; month <= months; month += 1) {
    total = total * (1 + rate) + monthly;
    if (month % 12 === 0 || month === months) years.push({ month, applied: roundMoney(initial + monthly * month), total: roundMoney(total) });
  }
  const applied = initial + monthly * months;
  return { total: roundMoney(total), applied: roundMoney(applied), interest: roundMoney(total - applied), years };
}

/** Depósito mensal que leva de `initial` até `target`. */
export function getMonthlyDeposit({ target, initial, rate, months }) {
  const factor = (1 + rate) ** months;
  const missing = target - initial * factor;
  if (missing <= 0) return 0;
  return missing / (rate === 0 ? months : (factor - 1) / rate);
}

/** Meses até alcançar o valor, ou nulo quando ele não é alcançado em cem anos. */
export function getMonthsToTarget({ target, initial, monthly, rate }) {
  let total = initial;
  for (let month = 0; month <= maxMonths; month += 1) {
    if (total >= target - 0.005) return month;
    total = total * (1 + rate) + monthly;
  }
  return null;
}

/** Preço teto pelo rendimento: quanto pagar para receber, no mínimo, o rendimento desejado. */
export const getYieldPrice = (yearlyIncome, wantedYield) => yearlyIncome / (wantedYield / 100);

/** Fórmula de Graham. Só vale para lucro e patrimônio positivos. */
export function getGrahamPrice(earnings, bookValue) {
  return earnings > 0 && bookValue > 0 ? Math.sqrt(22.5 * earnings * bookValue) : null;
}

/** Imposto de renda da renda fixa, que cai com o tempo. */
export function getFixedIncomeTax(days) {
  if (days <= 180) return 0.225;
  if (days <= 360) return 0.2;
  return days <= 720 ? 0.175 : 0.15;
}

/** Compara um título tributado com um isento, os dois em percentual do CDI. */
export function compareFixedIncome({ amount, months, cdi, taxedPercent, exemptPercent }) {
  const days = Math.round(months * 365 / 12);
  const daily = (1 + cdi / 100) ** (1 / 252) - 1;
  const workdays = months * 21;
  const gain = (percent) => amount * ((1 + daily * percent / 100) ** workdays - 1);
  const tax = getFixedIncomeTax(days);
  const taxedNet = gain(taxedPercent) * (1 - tax);
  const equivalent = daily > 0 ? ((1 + taxedNet / amount) ** (1 / workdays) - 1) / daily * 100 : null;
  return {
    tax, equivalent,
    taxedGross: roundMoney(gain(taxedPercent)), taxedNet: roundMoney(taxedNet), exempt: roundMoney(gain(exemptPercent)),
  };
}

/** Financiamento com parcela fixa (Price) e com amortização fixa (SAC). */
export function compareLoans({ amount, rate, months, extra = 0 }) {
  const installment = rate === 0 ? amount / months : amount * rate / (1 - (1 + rate) ** -months);
  const amortization = amount / months;
  let balance = amount;
  let paidInterest = 0;
  let count = 0;
  while (balance > 0.005 && count < months) {
    const interest = balance * rate;
    paidInterest += interest;
    balance -= Math.min(balance, installment - interest + extra);
    count += 1;
  }
  return {
    price: { installment: roundMoney(installment), interest: roundMoney(installment * months - amount) },
    sac: {
      first: roundMoney(amortization + amount * rate), last: roundMoney(amortization * (1 + rate)),
      interest: roundMoney(rate * amount * (months + 1) / 2),
    },
    withExtra: { months: count, interest: roundMoney(paidInterest) },
  };
}

/** Valor de hoje das parcelas, se o dinheiro ficar rendendo até cada vencimento. */
export function getPresentValue({ installment, count, rate, startsNow }) {
  let total = 0;
  for (let index = 0; index < count; index += 1) total += installment / (1 + rate) ** (index + (startsNow ? 0 : 1));
  return total;
}

/** Juros mensais embutidos no parcelamento, em percentual. Nulo quando não há juros. */
export function getHiddenRate({ cash, installment, count, startsNow }) {
  if (installment * count <= cash + 0.005) return null;
  // Se a entrada já paga o preço à vista, não sobra saldo financiado para calcular os juros.
  if (startsNow && installment >= cash) return null;
  let low = 0;
  let high = 10;
  for (let step = 0; step < 100; step += 1) {
    const middle = (low + high) / 2;
    if (getPresentValue({ installment, count, rate: middle, startsNow }) > cash) low = middle;
    else high = middle;
  }
  return low * 100;
}

/** Soma por cota do que teve data-com nos últimos doze meses. */
export function sumYearlyDividends(dividends, today) {
  const start = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  return Number((dividends ?? []).filter((item) => item.comDate > start && item.comDate <= today)
    .reduce((total, item) => total + item.amount, 0).toFixed(4));
}
