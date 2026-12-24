const dayMs = 86400000;
const monthEnd = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
const nextMonth = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 7);
const days = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / dayMs);
const isPaid = (payment, today) => payment.status === "received" && payment.paymentDate <= today;

/**
 * Monta patrimônio, valor aplicado e retorno de cada mês a partir das compras.
 * O retorno pesa cada compra pelos dias em que o dinheiro ficou aplicado no mês (Dietz modificado),
 * então aportar não conta como ganho.
 */
export function buildPerformance({ positions, fixedIncomeInvestments, assets, payments, today }) {
  const states = positions.filter((position) => position.assetOperations.length > 0).map((position) => ({
    position, months: assets?.[position.ticker]?.months ?? {}, index: 0, quantity: 0, cost: 0, price: 0,
  }));
  const fixed = fixedIncomeInvestments.filter((item) => item.purchaseDate && item.purchaseDate <= today);
  const starts = [...states.map((state) => state.position.assetOperations[0].operationDate), ...fixed.map((item) => item.purchaseDate)]
    .filter((date) => date <= today).sort();
  if (starts.length === 0) return { months: [], total: null, year: null, trailing: null, rows: [], unpriced: [] };

  const income = new Map();
  for (const payment of payments) {
    if (!isPaid(payment, today)) continue;
    const month = payment.paymentDate.slice(0, 7);
    income.set(month, (income.get(month) ?? 0) + payment.amount);
  }

  const current = today.slice(0, 7);
  const months = [];
  let previous = 0;
  let cumulative = 1;
  for (let month = starts[0].slice(0, 7); month <= current; month = nextMonth(month)) {
    const end = month === current ? today : monthEnd(month);
    const length = Number(monthEnd(month).slice(8));
    let value = 0;
    let applied = 0;
    let net = 0;
    let weighted = 0;
    const addFlow = (date, amount) => {
      net += amount;
      weighted += amount * (length - Number(date.slice(8)) + 1) / length;
    };

    for (const state of states) {
      const { assetOperations, currentPrice } = state.position;
      while (assetOperations[state.index]?.operationDate <= end) {
        const operation = assetOperations[state.index];
        state.index += 1;
        const amount = operation.quantity * operation.unitPrice;
        if (operation.operationType === "buy") {
          state.quantity = Number((state.quantity + operation.quantity).toFixed(8));
          state.cost += amount;
          addFlow(operation.operationDate, amount);
        } else {
          state.cost -= state.quantity > 0 ? state.cost / state.quantity * operation.quantity : 0;
          state.quantity = Number((state.quantity - operation.quantity).toFixed(8));
          addFlow(operation.operationDate, -amount);
        }
        state.price = operation.unitPrice;
      }
      // Sem fechamento no mês, vale o último preço conhecido.
      state.price = (month === current ? currentPrice : state.months[month]) ?? state.months[month] ?? state.price;
      if (state.quantity > 0) {
        value += state.quantity * state.price;
        applied += state.cost;
      }
    }
    for (const item of fixed) {
      if (item.purchaseDate > end) continue;
      const span = days(item.purchaseDate, today);
      const growth = item.currentAmount > 0 && item.amountInvested > 0 ? item.currentAmount / item.amountInvested : 1;
      // Só se conhece o valor de hoje, então o rendimento é distribuído por igual desde a compra.
      value += item.amountInvested * growth ** (span > 0 ? days(item.purchaseDate, end) / span : 1);
      applied += item.amountInvested;
      if (item.purchaseDate.slice(0, 7) === month) addFlow(item.purchaseDate, item.amountInvested);
    }

    const base = previous + weighted;
    const received = income.get(month) ?? 0;
    const monthly = base > 0.01 ? Math.max((value - previous - net + received) / base, -1) : null;
    cumulative *= 1 + (monthly ?? 0);
    months.push({ month, end, value, applied, received, monthly, cumulative: cumulative - 1 });
    previous = value;
  }

  const chain = (list) => list.reduce((total, item) => total * (1 + (item.monthly ?? 0)), 1) - 1;
  const inYear = (month, year) => month.startsWith(`${year}-`);
  return {
    months,
    total: cumulative - 1,
    year: chain(months.filter((item) => inYear(item.month, current.slice(0, 4)))),
    trailing: months.length > 12 ? chain(months.slice(-12)) : null,
    // Meses fechados, no formato usado pela comparação com CDI e índices.
    rows: months.filter((item) => item.month < current).reverse().map((item) => ({
      end: item.end, monthly: item.monthly, cumulative: item.cumulative,
      year: chain(months.filter((other) => inYear(other.month, item.month.slice(0, 4)) && other.month <= item.month)),
    })),
    unpriced: states.filter((state) => Object.keys(state.months).length === 0).map((state) => state.position.ticker),
  };
}

/** Lucro de um ativo contando valorização, vendas e proventos sobre tudo que foi comprado. */
export function getAssetResult(position, payments, today) {
  const start = new Date(Date.parse(today) - 365 * dayMs).toISOString().slice(0, 10);
  const own = payments.filter((payment) => payment.assetLabel === position.ticker && isPaid(payment, today));
  const dividends = own.reduce((total, payment) => total + payment.amount, 0);
  const lastYear = own.filter((payment) => payment.paymentDate > start).reduce((total, payment) => total + payment.amount, 0);
  const bought = position.assetOperations.reduce((total, operation) => (
    operation.operationType === "buy" ? total + operation.quantity * operation.unitPrice : total
  ), 0);
  const profit = position.currentValue === null ? null : position.unrealizedResult + position.realizedResult + dividends;
  return {
    dividends, profit,
    profitability: profit !== null && bought > 0 ? profit / bought : null,
    yieldOnCost: position.positionCost > 0 ? lastYear / position.positionCost : null,
  };
}
