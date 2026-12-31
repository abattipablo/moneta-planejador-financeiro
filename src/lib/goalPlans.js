import { getBondName } from "./bondName.js";
import { getMonthlyDeposit, getMonthsToTarget, toMonthlyRate } from "./calculators.js";
import { CARD_TYPE, getAccountBalance, getToday, roundMoney, shiftMonth } from "./finance.js";

/** Lugares onde o dinheiro de uma meta pode estar, com o valor de hoje. */
export function listGoalSources({ accounts, transactions, portfolio, fixedIncome, today = getToday() }) {
  return [
    ...accounts.filter((account) => account.type !== CARD_TYPE).map((account) => ({
      key: `account:${account.id}`, label: account.name, group: "Contas", value: getAccountBalance(account, transactions, today),
    })),
    ...(portfolio.summary.count > 0
      ? [{ key: "portfolio", label: "Toda a carteira", group: "Investimentos", value: roundMoney(portfolio.summary.currentValue) }] : []),
    ...fixedIncome.map((item) => ({
      key: `fixed:${item.id}`, label: getBondName(item), group: "Investimentos",
      value: roundMoney(Number.isFinite(item.currentAmount) ? item.currentAmount : item.amountInvested),
    })),
    ...portfolio.positions.filter((item) => item.totalQuantity > 0).map((item) => ({
      key: `asset:${item.id}`, label: item.ticker, group: "Investimentos", value: roundMoney(item.currentValue ?? item.positionCost),
    })),
  ];
}

const isAccount = (key) => key.startsWith("account:");

export const sumSources = (sources) => roundMoney(sources.reduce((total, item) => total + Math.max(item.value, 0), 0));

/** O mesmo dinheiro não pode contar em duas metas. A carteira inteira já inclui cada investimento. */
export function isSourceTaken(key, usedKeys) {
  return usedKeys.some((used) => used === key || (!isAccount(used) && !isAccount(key) && (used === "portfolio" || key === "portfolio")));
}

/** Junta a meta com o plano guardado no perfil e o valor atual de cada lugar onde o dinheiro está. */
export function resolveGoal(goal, plan, sources) {
  // Os planos antigos tinham um lugar só, em `source`.
  const sourceKeys = plan?.sources ?? (plan?.source ? [plan.source] : []);
  const found = sources.filter((item) => sourceKeys.includes(item.key));
  return {
    ...goal, sources: found, sourceKeys, monthly: plan?.monthly ?? 0, rate: plan?.rate ?? 0,
    isSourceMissing: found.length < sourceKeys.length,
    savedAmount: found.length > 0 ? sumSources(found) : goal.savedAmount,
  };
}

const monthsBetween = (first, second) => {
  const [firstYear, firstMonth] = first.split("-").map(Number);
  const [secondYear, secondMonth] = second.split("-").map(Number);
  return (secondYear - firstYear) * 12 + secondMonth - firstMonth;
};

/** Pontos do gráfico: por mês nas metas curtas, por trimestre nas médias e por ano nas longas. */
function getPoints({ initial, monthly, rate, months }) {
  const step = months <= 18 ? 1 : months <= 60 ? 3 : 12;
  const points = [];
  let total = initial;
  for (let month = 1; month <= months; month += 1) {
    total = total * (1 + rate) + monthly;
    if (month % step === 0 || month === months) points.push({ month, applied: roundMoney(initial + monthly * month), total: roundMoney(total) });
  }
  return points;
}

/** Quando a meta chega guardando `monthly` por mês e se dá tempo até o prazo. */
export function projectGoal({ goal, monthly, today = getToday() }) {
  const month = today.slice(0, 7);
  const rate = toMonthlyRate(goal.rate);
  const values = { target: goal.targetAmount, initial: goal.savedAmount, rate };
  const months = getMonthsToTarget({ ...values, monthly });
  const deadlineMonths = goal.deadline && goal.deadline >= today ? Math.max(1, monthsBetween(month, goal.deadline.slice(0, 7))) : null;
  const needed = deadlineMonths ? Math.ceil(getMonthlyDeposit({ ...values, months: deadlineMonths }) * 100 - 1e-6) / 100 : null;
  return {
    months, needed, isDone: months === 0,
    arrival: months === null ? null : shiftMonth(month, months),
    isOnTime: deadlineMonths && months !== null ? months <= deadlineMonths : deadlineMonths ? false : null,
    points: months ? getPoints({ ...values, monthly, months }) : [],
  };
}
