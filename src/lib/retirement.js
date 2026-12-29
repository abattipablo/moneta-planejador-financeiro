import { getMonthlyDeposit, growSavings } from "./calculators.js";
import { roundMoney } from "./finance.js";

/** Rendimento mensal acima da inflação. */
export const getRealRate = (annual, inflation) => ((1 + annual / 100) / (1 + inflation / 100)) ** (1 / 12) - 1;

/** Patrimônio que paga `income` por mês, para sempre ou pelo número de meses. Nulo quando não é possível. */
function getNestEgg(income, rate, months) {
  if (income === 0) return 0;
  if (months === null) return rate > 0 ? income / rate : null;
  return Math.abs(rate) < 1e-9 ? income * months : income * (1 - (1 + rate) ** -months) / rate;
}

/**
 * Tudo em dinheiro de hoje: a inflação já sai do rendimento e o aporte sobe junto com ela.
 * `mode` "keep" vive só do rendimento; "spend" usa o patrimônio até `untilAge`.
 */
export function planRetirement({ age, retireAge, untilAge, income, otherIncome, initial, monthly, annual, inflation, mode }) {
  const rate = getRealRate(annual, inflation);
  const wanted = Math.max(income - otherIncome, 0);
  const getTarget = (at) => getNestEgg(wanted, rate, mode === "keep" ? null : (untilAge - at) * 12);
  const months = (retireAge - age) * 12;
  const target = getTarget(retireAge);
  if (target === null) return { error: "Para viver só do rendimento, ele precisa ficar acima da inflação." };

  const grown = growSavings({ initial, monthly, rate, months });
  const perReal = getNestEgg(1, rate, mode === "keep" ? null : (untilAge - retireAge) * 12);
  const monthlyIncome = (perReal === null ? 0 : grown.total / perReal) + otherIncome;
  let earliest = null;
  const lastAge = mode === "keep" ? 100 : untilAge - 1;
  for (let at = age; at <= lastAge && earliest === null; at += 1) {
    if (growSavings({ initial, monthly, rate, months: (at - age) * 12 }).total >= getTarget(at) - 0.005) earliest = at;
  }
  const inflationFactor = (1 + inflation / 100) ** (retireAge - age);
  return {
    target: roundMoney(target), total: grown.total, applied: grown.applied, years: grown.years, earliest,
    monthlyIncome: roundMoney(monthlyIncome), futureIncome: roundMoney(monthlyIncome * inflationFactor),
    futureTotal: roundMoney(grown.total * inflationFactor), futureWanted: roundMoney(income * inflationFactor),
    needed: Math.max(0, Math.ceil(getMonthlyDeposit({ target, initial, rate, months }) * 100 - 1e-6) / 100),
    share: income > 0 ? monthlyIncome / income : 1, realAnnual: ((1 + rate) ** 12 - 1) * 100,
  };
}
