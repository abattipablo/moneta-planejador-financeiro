import { getBondName } from "./bondName.js";
import { buildComparison } from "./portfolioCharts.js";
import { formatMoney, formatPercent } from "./portfolioFormat.js";
import { getMilestones } from "./portfolioMilestones.js";
import { buildPerformance } from "./portfolioPerformance.js";

const fixedKeys = ["fixed-income", "treasury"];
const benchmarkNames = { cdi: "CDI", ipca: "IPCA", ibov: "Ibovespa", ifix: "IFIX" };
const sum = (items, getValue) => items.reduce((total, item) => total + getValue(item), 0);
const percent = (value) => formatPercent(value);
/** `passed` nulo quer dizer que falta dado. Esses pontos não entram na conta. */
const check = (title, passed, detail) => ({ title, passed, detail });

/** Junta os ativos pelo setor ou segmento. Quem não tem a informação fica em um grupo separado. */
export function groupByProfile(assets, profiles, field) {
  const total = sum(assets, (asset) => asset.value);
  const groups = new Map();
  for (const { ticker, value } of assets) {
    const label = profiles[ticker]?.[field] || "Sem informação";
    const group = groups.get(label) ?? { key: label, label, value: 0, tickers: [] };
    group.value += value;
    group.tickers.push(ticker);
    groups.set(label, group);
  }
  return [...groups.values()].map((group) => ({ ...group, share: total > 0 ? group.value / total : 0 }))
    .sort((first, second) => second.value - first.value);
}

/** Quanto da carteira está em renda fixa e quanto oscila com o mercado. */
export function getRisk(groups, summary) {
  if (!(summary.currentValue > 0)) return null;
  const variable = sum(groups.filter((group) => !fixedKeys.includes(group.key)), (group) => group.currentValue) / summary.currentValue;
  return { variable, label: variable <= 0.3 ? "Conservadora" : variable <= 0.6 ? "Moderada" : "Arrojada" };
}

/** Retorno de cada ativo no período. Quem foi comprado depois do início conta desde a compra. */
export function getAssetReturns({ positions, fixedIncomeInvestments, assets, payments, today, range }) {
  const titles = new Map();
  for (const item of fixedIncomeInvestments) titles.set(item.name, [...titles.get(item.name) ?? [], item]);
  const scopes = [
    ...positions.filter((position) => position.totalQuantity > 0 && position.currentPrice !== null)
      .map((position) => ({ label: position.ticker, positions: [position], fixedIncomeInvestments: [] })),
    ...[...titles].filter(([, items]) => items.every((item) => item.currentAmount > 0))
      .map(([label, items]) => ({ label, positions: [], fixedIncomeInvestments: items })),
  ];
  return scopes.flatMap(({ label, ...scope }) => {
    const { months, unpriced } = buildPerformance({ ...scope, assets, today, payments: payments.filter((payment) => payment.assetLabel === label) });
    const inRange = range === "year" ? months.filter((item) => item.month.startsWith(today.slice(0, 4))) : range === "all" ? months : months.slice(-Number(range));
    if (inRange.length === 0 || unpriced.length > 0) return [];
    return [{ label: scope.fixedIncomeInvestments[0] ? getBondName(scope.fixedIncomeInvestments[0]) : label, value: inRange.reduce((total, item) => total * (1 + (item.monthly ?? 0)), 1) - 1 }];
  }).sort((first, second) => second.value - first.value);
}

function checkDiversification({ groups, summary, concentration, targets, profiles }) {
  const { assets, classes } = concentration;
  const variable = groups.filter((group) => !fixedKeys.includes(group.key)).flatMap((group) => group.positions)
    .map((position) => ({ ticker: position.ticker, value: position.currentValue ?? position.positionCost })).sort((first, second) => second.value - first.value);
  const share = (value) => value / summary.currentValue;
  const top = variable.slice(0, 3);
  const topShare = share(sum(top, (item) => item.value));
  const fixedShare = share(sum(groups.filter((group) => fixedKeys.includes(group.key)), (group) => group.currentValue));
  const checks = [
    check("Pelo menos 3 tipos de ativo", classes.length >= 3, `A carteira tem ${classes.length}: ${classes.map((item) => item.label).join(", ")}.`),
    check("Nenhum tipo passa de 60%", classes[0].share <= 0.6, `O maior é ${classes[0].label}, com ${percent(classes[0].share)}.`),
    check("Pelo menos 10 ativos", assets.length >= 10, `A carteira tem ${assets.length}.`),
    check("Parte em renda fixa ou Tesouro (10% ou mais)", fixedShare >= 0.1, `Hoje são ${percent(fixedShare)}.`),
    variable.length === 0 ? check("Nenhum ativo de renda variável passa de 15%", null, "Não há renda variável na carteira.")
      : check("Nenhum ativo de renda variável passa de 15%", share(variable[0].value) <= 0.15, `O maior é ${variable[0].ticker}, com ${percent(share(variable[0].value))} da carteira.`),
    variable.length < 4 ? check("Os 3 maiores de renda variável somam até 40%", null, "Precisa de pelo menos 4 ativos de renda variável.")
      : check("Os 3 maiores de renda variável somam até 40%", topShare <= 0.4, `${top.map((item) => item.ticker).join(", ")} somam ${percent(topShare)} da carteira.`),
  ];
  const stocks = (groups.find((group) => group.key === "stocks")?.positions ?? []).map((position) => ({ ticker: position.ticker, value: position.currentValue ?? position.positionCost }));
  const sectors = groupByProfile(stocks, profiles, "sector").filter((item) => item.label !== "Sem informação");
  if (stocks.length > 0) checks.push(sectors.length === 0 ? check("Nenhum setor passa de 40% das ações", null, "O setor das empresas ainda não foi encontrado.")
    : check("Nenhum setor passa de 40% das ações", sectors[0].share <= 0.4, `O maior é ${sectors[0].label}, com ${percent(sectors[0].share)} das ações.`));
  const distances = Object.entries(targets).map(([key, target]) => {
    const group = groups.find((item) => item.key === key);
    return { label: group?.label ?? key, difference: share(group?.currentValue ?? 0) * 100 - target };
  }).sort((first, second) => Math.abs(second.difference) - Math.abs(first.difference));
  checks.push(distances.length === 0 ? check("Cada tipo a até 5 pontos da sua meta", null, "Defina a alocação ideal em Metas para comparar.")
    : check("Cada tipo a até 5 pontos da sua meta", Math.abs(distances[0].difference) <= 5,
      `O mais distante é ${distances[0].label}: ${Math.abs(distances[0].difference).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} pontos ${distances[0].difference > 0 ? "acima" : "abaixo"} do ideal.`));
  return checks;
}

function checkIncome({ payments, income, averages, goals, today }) {
  const paid = payments.filter((payment) => payment.status === "received" && payment.paymentDate <= today);
  if (paid.length === 0) return [check("Recebeu proventos", false, "Nenhum provento recebido até hoje.")];
  const months = income.months.filter((month) => month.key <= today.slice(0, 7));
  const withIncome = months.filter((month) => month.received > 0).length;
  const start = months[0].key;
  const byAsset = new Map();
  for (const payment of paid) if (payment.paymentDate.slice(0, 7) >= start) byAsset.set(payment.assetLabel, (byAsset.get(payment.assetLabel) ?? 0) + payment.amount);
  const [biggest] = [...byAsset].sort((first, second) => second[1] - first[1]);
  const yearAgo = averages.at(-13);
  const goalsList = getMilestones(goals, "income");
  const next = goalsList.find((target) => target > income.trailingAverage);
  return [
    check("Recebeu em todos os últimos 12 meses", withIncome === 12, `Entrou dinheiro em ${withIncome} dos 12 meses.`),
    !yearAgo ? check("Média maior que a de um ano atrás", null, "Precisa de mais de 12 meses de proventos.")
      : check("Média maior que a de um ano atrás", income.trailingAverage > yearAgo.value, `Era ${formatMoney(yearAgo.value)} por mês e agora é ${formatMoney(income.trailingAverage)}.`),
    !biggest ? check("Nenhum ativo paga mais de 40% dos proventos", null, "Nada recebido nos últimos 12 meses.")
      : check("Nenhum ativo paga mais de 40% dos proventos", biggest[1] / income.trailingTotal <= 0.4, `O maior pagador é ${biggest[0]}, com ${percent(biggest[1] / income.trailingTotal)} em 12 meses.`),
    check("Já tem provento a receber", income.announcedTotal > 0, income.announcedTotal > 0 ? `São ${formatMoney(income.announcedTotal)} anunciados.` : "Nenhum anunciado para as suas cotas."),
    goalsList.length === 0 ? check("Média bate a sua meta", null, "Crie uma meta de proventos em Metas para comparar.")
      : check("Média bate a sua meta", !next, next ? `Faltam ${formatMoney(next - income.trailingAverage)} por mês para chegar em ${formatMoney(next)}.` : `A média de ${formatMoney(income.trailingAverage)} passou de todas as metas.`),
  ];
}

function checkReturns({ performance, series, seriesFailed, positions, results }) {
  const { labels, lines } = buildComparison(performance.rows, series, Object.keys(benchmarkNames), 12);
  const span = labels.length - 1;
  const period = span === 1 ? "no último mês fechado" : `nos últimos ${span} meses fechados`;
  const versus = Object.entries(benchmarkNames).map(([key, name]) => {
    const own = lines.portfolio?.at(-1);
    const other = lines[key]?.at(-1);
    const title = `Rendeu mais que o ${name}`;
    if (!Number.isFinite(own)) return check(title, null, "Precisa de pelo menos um mês fechado.");
    if (!Number.isFinite(other)) return check(title, null, series ? "O índice ainda não tem todos os meses." : seriesFailed ? "Não consegui consultar o índice agora." : "Consultando o índice…");
    return check(title, own > other, `Carteira ${percent(own)} e ${name} ${percent(other)}, ${period}.`);
  });
  const priced = positions.filter((position) => position.totalQuantity > 0 && results.get(position.id)?.profitability != null);
  const winners = priced.filter((position) => results.get(position.id).profit > 0).length;
  const falls = priced.filter((position) => position.positionCost > 0).map((position) => ({ ticker: position.ticker, change: position.unrealizedResult / position.positionCost })).sort((first, second) => first.change - second.change);
  const valid = performance.rows.slice(0, 12).filter((row) => row.monthly !== null);
  const positive = valid.filter((row) => row.monthly > 0).length;
  return [
    ...versus,
    check("Carteira no positivo desde o início", performance.total === null ? null : performance.total > 0, performance.total === null ? "Sem histórico." : `Retorno de ${percent(performance.total)}.`),
    valid.length === 0 ? check("Mais meses de alta do que de queda", null, "Precisa de pelo menos um mês fechado.")
      : check("Mais meses de alta do que de queda", positive > valid.length / 2, `${positive} de ${valid.length} meses subiram.`),
    priced.length === 0 ? check("Mais da metade dos ativos no lucro", null, "Sem renda variável com preço atual.")
      : check("Mais da metade dos ativos no lucro", winners > priced.length / 2, `${winners} de ${priced.length}, contando proventos e vendas.`),
    falls.length === 0 ? check("Nenhum ativo caiu mais de 30%", null, "Sem renda variável com preço atual.")
      : check("Nenhum ativo caiu mais de 30%", falls[0].change >= -0.3, `A maior variação para baixo é de ${falls[0].ticker}: ${percent(falls[0].change)} sobre o preço médio.`),
  ];
}

/** Quatro critérios por empresa. Passa quem cumpre pelo menos três dos que têm dado. */
export function checkCompany(ticker, company) {
  if (!company) return check(ticker, null, "Os números dessa empresa não foram encontrados.");
  const { years, trailingProfit, equity } = company;
  const first = years[0];
  const last = years.at(-1);
  const returnOnEquity = equity > 0 && trailingProfit !== null ? trailingProfit / equity : null;
  const rules = [
    [trailingProfit === null ? null : trailingProfit > 0, "lucro em 12 meses"],
    [years.length < 2 ? null : years.every((row) => row.profit > 0), `lucro em todos os últimos ${years.length} anos`],
    [years.length < 2 ? null : last.profit > first.profit, `lucro de ${last?.year} maior que o de ${first?.year}`],
    [returnOnEquity === null ? null : returnOnEquity >= 0.1, returnOnEquity === null ? "ROE" : `ROE de 10% ou mais (${percent(returnOnEquity)})`],
  ].filter(([passed]) => passed !== null);
  if (rules.length < 2) return check(ticker, null, "Faltam números dessa empresa.");
  const passed = rules.filter(([isMet]) => isMet);
  const list = (items) => items.map(([, label]) => label).join(", ");
  const failed = rules.filter(([isMet]) => !isMet);
  return check(`${ticker}: ${passed.length} de ${rules.length}`, passed.length >= Math.min(3, rules.length),
    [passed.length > 0 && `Cumpre: ${list(passed)}.`, failed.length > 0 && `Não cumpre: ${list(failed)}.`].filter(Boolean).join(" "));
}

/** Pontos conferidos em cada assunto. São regras gerais e iguais para todos, não uma recomendação. */
export function buildAnalysis(data) {
  return [
    { key: "diversification", title: "Diversificação", checks: checkDiversification(data) },
    { key: "income", title: "Proventos", checks: checkIncome(data) },
    { key: "returns", title: "Rentabilidade", checks: checkReturns(data) },
  ];
}

export function countChecks(checks) {
  const known = checks.filter((item) => item.passed !== null);
  return { passed: known.filter((item) => item.passed).length, total: known.length };
}
