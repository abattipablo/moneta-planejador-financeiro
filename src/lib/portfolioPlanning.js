import { getBondName } from "./bondName.js";
import { calculatePosition } from "./investmentPortfolio.js";

function share(value, total) {
  return total > 0 ? value / total : null;
}

export function buildConcentration(groups, summary) {
  const assets = [];
  const classes = [];

  for (const group of groups) {
    if (group.count === 0) continue;
    classes.push({ key: group.key, label: group.label, value: group.currentValue, share: share(group.currentValue, summary.currentValue) });

    for (const position of group.positions) {
      const value = position.currentValue ?? position.positionCost;
      assets.push({
        key: `market-${position.id}`,
        label: position.ticker || position.name,
        detail: position.name,
        value,
        share: share(value, summary.currentValue),
        estimated: position.currentValue == null,
      });
    }

    const titles = new Map();
    for (const investment of group.fixedIncomeInvestments) {
      const key = JSON.stringify([
        investment.category, investment.name.trim().toLocaleLowerCase("pt-BR"),
        investment.issuer?.trim().toLocaleLowerCase("pt-BR"),
        investment.indexer, investment.maturityDate,
      ]);
      const title = titles.get(key) ?? {
        key,
        label: getBondName(investment),
        detail: [investment.issuer, group.label].filter(Boolean).join(" · "),
        value: 0,
        estimated: false,
      };
      const hasBalance = Number.isFinite(investment.currentAmount);
      title.value += hasBalance ? investment.currentAmount : investment.amountInvested;
      title.estimated ||= !hasBalance;
      titles.set(key, title);
    }
    for (const title of titles.values()) assets.push({ ...title, share: share(title.value, summary.currentValue) });
  }

  return {
    assets: assets.sort((a, b) => b.value - a.value),
    classes: classes.sort((a, b) => b.value - a.value),
  };
}

export function simulateContribution({ position, groups, summary, targets, quantity, unitPrice, fees = 0, budget = null }) {
  const selectedGroup = groups.find((group) => group.positions.some((item) => item.id === position?.id));
  const validQuantity = Number.isFinite(quantity) && quantity > 0 && Number(quantity.toFixed(8)) === quantity;
  if (!selectedGroup || !validQuantity || !Number.isFinite(unitPrice) || unitPrice <= 0 || !Number.isFinite(fees) || fees < 0) {
    return { error: "Selecione um ativo e informe quantidade, preço e taxas válidos." };
  }

  const amount = quantity * unitPrice + fees;
  if (!Number.isFinite(amount)) return { error: "O valor simulado ultrapassa o limite de cálculo." };
  if (budget !== null && (!Number.isFinite(budget) || budget <= 0 || Math.round(amount * 100) > Math.round(budget * 100))) {
    return { error: "Informe um orçamento válido que cubra a compra e as taxas." };
  }

  const simulatedPosition = calculatePosition(position, [
    ...position.assetOperations,
    {
      investmentId: position.id,
      operationType: "buy",
      // Insere a compra depois de todo o histórico, sem alterar operações reais.
      operationDate: "9999-12-31",
      createdAt: "9999-12-31T23:59:59.999Z",
      quantity,
      unitPrice,
      fees,
    },
  ], { price: position.currentPrice });

  const currentValue = position.currentValue ?? position.positionCost;
  const addedValue = quantity * (position.currentPrice ?? unitPrice);
  const nextPortfolioValue = summary.currentValue + addedValue;
  const distribution = groups.filter((group) => group.count > 0).map((group) => {
    const nextValue = group.currentValue + (group.key === selectedGroup.key ? addedValue : 0);
    return {
      key: group.key,
      label: group.label,
      currentShare: share(group.currentValue, summary.currentValue),
      nextShare: share(nextValue, nextPortfolioValue),
      target: Number.isFinite(targets[group.key]) ? targets[group.key] / 100 : null,
    };
  });
  return {
    amount,
    remaining: budget === null ? null : Math.max(0, budget - amount),
    quantity: simulatedPosition.totalQuantity,
    averagePrice: simulatedPosition.averagePrice,
    currentShare: share(currentValue, summary.currentValue),
    nextShare: share(currentValue + addedValue, nextPortfolioValue),
    estimated: summary.hasMissingValues,
    usesPaidPrice: position.currentPrice == null,
    distribution,
  };
}
