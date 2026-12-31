import { addDays, countsInBudget, csvCell, formatDate, formatMoney, getOwnValue, roundMoney, shiftMonth, signedValue, toCsv, toIsoDate } from "./finance.js";

export const exportTypes = [
  { key: "income", label: "Receitas", singular: "Receita", group: "transactions" },
  { key: "expense", label: "Despesas", singular: "Despesa", group: "transactions" },
  { key: "investment", label: "Investimentos lançados nas contas", singular: "Investimento", group: "transactions" },
  { key: "buy", label: "Compras de ativos", singular: "Compra", group: "portfolio" },
  { key: "sell", label: "Vendas de ativos", singular: "Venda", group: "portfolio" },
  { key: "fixed", label: "Aplicações em renda fixa", singular: "Renda fixa", group: "portfolio" },
  { key: "dividend", label: "Proventos", singular: "Provento", group: "portfolio" },
];
const typeNames = new Map(exportTypes.map((item) => [item.key, item.singular]));

export const exportPeriods = [
  ["month", "Este mês"], ["last-month", "Mês passado"], ["year", "Este ano"], ["last-year", "Ano passado"],
  ["30-days", "Últimos 30 dias"], ["60-days", "Últimos 60 dias"], ["90-days", "Últimos 90 dias"],
  ["12-months", "Últimos 12 meses"], ["all", "Todo o histórico"], ["custom", "Escolher datas"],
];

function monthEnd(month) {
  const [year, number] = month.split("-").map(Number);
  return toIsoDate(new Date(year, number, 0));
}

/** Datas de início e fim de um período pronto. Vazio significa sem limite. */
export function getExportRange(period, today) {
  const month = today.slice(0, 7);
  const year = Number(today.slice(0, 4));
  if (period.endsWith("-days")) return { start: addDays(today, 1 - parseInt(period, 10)), end: today };
  switch (period) {
    case "month": return { start: `${month}-01`, end: monthEnd(month) };
    case "last-month": return { start: `${shiftMonth(month, -1)}-01`, end: monthEnd(shiftMonth(month, -1)) };
    case "year": return { start: `${year}-01-01`, end: `${year}-12-31` };
    case "last-year": return { start: `${year - 1}-01-01`, end: `${year - 1}-12-31` };
    case "12-months": return { start: `${shiftMonth(month, -11)}-01`, end: monthEnd(month) };
    default: return { start: "", end: "" };
  }
}

/** Junta tudo em um formato só. O valor é positivo quando o dinheiro entra e negativo quando sai. */
export function buildExportRows({ accounts, dividends, fixedIncome, investments, operations, transactions }) {
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const assets = new Map(investments.map((investment) => [investment.id, investment]));
  const byTicker = new Map(investments.map((investment) => [investment.ticker, investment]));

  return [
    ...transactions.map((item) => ({
      key: item.type, date: item.date, description: item.description, category: item.category,
      accountId: item.accountId, account: accountNames.get(item.accountId), value: signedValue(item),
      inBudget: countsInBudget(item), status: countsInBudget(item) ? "Conta no orçamento" : "Fora do orçamento", note: item.isPending ? "Compra pendente no banco" : getOwnValue(item) < item.value ? `Sua parte: ${formatMoney(getOwnValue(item))}` : item.note,
    })),
    ...operations.map((item) => {
      const asset = assets.get(item.investmentId);
      const total = roundMoney(item.quantity * item.unitPrice);
      return {
        key: item.operationType, date: item.operationDate, description: asset?.name, category: asset?.type, asset: asset?.ticker,
        quantity: item.quantity, unitPrice: item.unitPrice, value: item.operationType === "buy" ? -total : total,
      };
    }),
    ...fixedIncome.map((item) => ({
      key: "fixed", date: item.purchaseDate, description: [item.name, item.issuer].filter(Boolean).join(" - "),
      category: item.category, asset: item.name, value: -item.amountInvested,
      note: item.maturityDate ? `Vence em ${formatDate(item.maturityDate)}` : "",
    })),
    ...dividends.map((item) => ({
      key: "dividend", date: item.paymentDate, description: byTicker.get(item.assetLabel)?.name ?? item.assetLabel,
      category: byTicker.get(item.assetLabel)?.type, asset: item.assetLabel, quantity: item.eligibleQuantity,
      unitPrice: item.amountPerUnit, value: item.amount, status: item.isExpected ? "A receber" : "Recebido",
      note: item.source === "market" ? `Calculado pelo Moneta${item.isEstimatedDate ? ", data estimada" : ""}` : "",
    })),
  ].sort((first, second) => (second.date ?? "").localeCompare(first.date ?? ""));
}

/** Conta e categoria valem para os lançamentos; ativo vale para a carteira. */
export function filterExportRows(rows, { accountId = "", asset = "", category = "", end = "", includeOutside = false, start = "" }) {
  return rows.filter((row) => {
    if ((start && !(row.date >= start)) || (end && !(row.date <= end))) return false;
    if (row.inBudget === undefined) return !asset || row.asset === asset;
    return (includeOutside || row.inBudget) && (!accountId || row.accountId === accountId) && (!category || row.category === category);
  });
}

export function summarizeExport(rows) {
  const totals = Object.fromEntries(exportTypes.map(({ key }) => [key, { count: 0, total: 0 }]));
  for (const row of rows) {
    totals[row.key].count += 1;
    totals[row.key].total += Math.abs(row.value);
  }
  for (const item of Object.values(totals)) item.total = roundMoney(item.total);
  return totals;
}

// Criptomoedas usam até oito casas decimais.
const decimal = (value) => (value == null ? "" : value.toFixed(8).replace(/\.?0+$/, "").replace(".", ","));

export function buildExportCsv(rows) {
  return toCsv(
    ["Data", "Tipo", "Descrição", "Categoria", "Conta", "Ativo", "Quantidade", "Preço unitário", "Valor", "Situação", "Observação"],
    rows.map((row) => [
      csvCell(row.date ? formatDate(row.date) : ""), csvCell(typeNames.get(row.key)), csvCell(row.description), csvCell(row.category),
      csvCell(row.account), csvCell(row.asset), decimal(row.quantity), decimal(row.unitPrice),
      row.value.toFixed(2).replace(".", ","), csvCell(row.status), csvCell(row.note),
    ]),
  );
}
