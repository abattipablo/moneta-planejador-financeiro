const classes = [
  ["stocks", "Ações"],
  ["fiis", "FIIs"],
  ["etfs", "ETFs"],
  ["fixed-income", "Renda fixa"],
  ["treasury", "Tesouro Direto"],
  ["crypto", "Criptomoedas"],
  ["other", "Outros"],
];

function compareOperations(first, second) {
  const dateOrder = first.operationDate.localeCompare(second.operationDate);
  return dateOrder || first.createdAt.localeCompare(second.createdAt);
}

// O formulário aceita quantidades com até oito casas decimais.
function roundQuantity(quantity) {
  return Number(quantity.toFixed(8));
}

function calculatePositionFromSortedOperations(investment, assetOperations, quote) {
  let totalQuantity = 0;
  let positionCost = 0;
  let realizedResult = 0;

  for (const operation of assetOperations) {
    if (operation.operationType === "buy") {
      totalQuantity = roundQuantity(totalQuantity + operation.quantity);
      positionCost += operation.quantity * operation.unitPrice + operation.fees;
      continue;
    }

    const averagePrice = totalQuantity > 0 ? positionCost / totalQuantity : 0;
    const removedCost = averagePrice * operation.quantity;
    const saleValue = operation.quantity * operation.unitPrice - operation.fees;
    totalQuantity = roundQuantity(totalQuantity - operation.quantity);
    positionCost = totalQuantity === 0 ? 0 : positionCost - removedCost;
    realizedResult += saleValue - removedCost;
  }

  const averagePrice = totalQuantity > 0 ? positionCost / totalQuantity : 0;
  const currentPrice = Number.isFinite(quote?.price) && quote.price > 0 ? quote.price : null;
  const currentValue = currentPrice === null ? null : totalQuantity * currentPrice;
  const unrealizedResult = currentValue === null ? 0 : currentValue - positionCost;

  return { ...investment, assetOperations, averagePrice, currentPrice, currentValue, positionCost, realizedResult, totalQuantity, unrealizedResult };
}

export function calculatePosition(investment, operations, quote) {
  const assetOperations = operations
    .filter((operation) => operation.investmentId === investment.id)
    .sort(compareOperations);
  return calculatePositionFromSortedOperations(investment, assetOperations, quote);
}

export function getAvailableQuantity(position, date) {
  if (!position) return 0;

  return roundQuantity(position.assetOperations
    .filter((operation) => operation.operationDate <= date)
    .reduce((total, operation) => total + (
      operation.operationType === "buy" ? operation.quantity : -operation.quantity
    ), 0));
}

export function getVariableClass(type) {
  switch (type) {
    case "Ações": return "stocks";
    case "Fundos imobiliários":
    case "FIIs": return "fiis";
    case "ETFs": return "etfs";
    case "Criptomoedas": return "crypto";
    default: return "other";
  }
}

function emptyTotals() {
  return { cost: 0, currentValue: 0, hasMissingValues: false, openResult: null, realizedResult: 0, count: 0 };
}

function addOpenValue(totals, cost, currentValue) {
  totals.count += 1;
  totals.cost += cost;
  totals.currentValue += currentValue ?? cost;
  if (currentValue === null) {
    totals.hasMissingValues = true;
  } else {
    totals.openResult = (totals.openResult ?? 0) + currentValue - cost;
  }
}

export function buildPortfolio({ investments, investmentOperations, investmentQuotes, fixedIncomeInvestments }) {
  const operationsByInvestment = new Map();
  for (const operation of investmentOperations) {
    const history = operationsByInvestment.get(operation.investmentId) ?? [];
    history.push(operation);
    operationsByInvestment.set(operation.investmentId, history);
  }
  for (const history of operationsByInvestment.values()) history.sort(compareOperations);

  const groups = classes.map(([key, label]) => ({
    key, label, positions: [], fixedIncomeInvestments: [], ...emptyTotals(),
  }));
  const groupsByKey = new Map(groups.map((group) => [group.key, group]));
  const summary = emptyTotals();

  const positions = investments.map((investment) => {
    const position = calculatePositionFromSortedOperations(
      investment,
      operationsByInvestment.get(investment.id) ?? [],
      investmentQuotes[investment.ticker],
    );
    const group = groupsByKey.get(getVariableClass(investment.type));
    group.realizedResult += position.realizedResult;
    summary.realizedResult += position.realizedResult;
    if (position.totalQuantity > 0) {
      group.positions.push(position);
      addOpenValue(group, position.positionCost, position.currentValue);
      addOpenValue(summary, position.positionCost, position.currentValue);
    }
    return position;
  });

  for (const investment of fixedIncomeInvestments) {
    // Fundos, previdência e COE chegam do banco sem categoria nem indexador de renda fixa.
    const isUnclassified = investment.category === "Outro" && investment.indexer === "Outro";
    const group = groupsByKey.get(investment.category === "Tesouro Direto" ? "treasury" : isUnclassified ? "other" : "fixed-income");
    const currentValue = Number.isFinite(investment.currentAmount) ? investment.currentAmount : null;
    group.fixedIncomeInvestments.push(investment);
    addOpenValue(group, investment.amountInvested, currentValue);
    addOpenValue(summary, investment.amountInvested, currentValue);
  }

  // Posições encerradas seguem no resultado realizado, mas não contam na alocação atual.
  const populatedGroups = groups.filter((group) => group.count > 0 || group.realizedResult !== 0);
  for (const group of populatedGroups) {
    if (group.count === 0) group.openResult = 0;
  }
  if (summary.count === 0) summary.openResult = 0;

  return { positions, groups: populatedGroups, summary };
}
