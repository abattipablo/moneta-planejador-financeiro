import { formatSyncTime } from "./daySummary.js";
import { formatPercent } from "./digests.js";
import { formatDate, formatMoney, getOwnValue } from "./finance.js";

// O widget do celular só desenha o que vem daqui: os textos já saem prontos.
const maxLines = 6;
const shortDate = (date) => formatDate(date, { day: "2-digit", month: "2-digit" });
const toneOf = (value) => (value > 0 ? "good" : value < 0 ? "bad" : "");
const formatChange = (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatMoney(Math.abs(value))}`;

// O banco pode levar um ou dois dias para mostrar uma compra: só com o dia de hoje, a página viveria zerada.
function buildSpendingPage({ bank, spending, today, week }) {
  const { budget } = spending;
  const { paidBack } = week;
  const items = week.items.filter((item) => getOwnValue(item) > 0).sort((first, second) => second.date.localeCompare(first.date));
  const budgetText = budget && (budget.left < 0 ? `Passou ${formatMoney(-budget.left)} no mês` : `Restam ${formatMoney(budget.left)} no mês`);
  return {
    // De madrugada o celular ainda pode ter os dados de ontem: aí ele troca o título por este.
    title: "Gastos em 7 dias", pastTitle: `7 dias até ${shortDate(today)}`, value: formatMoney(week.total), tone: "",
    detail: [`Hoje, ${shortDate(today)}: ${formatMoney(spending.total)}`, budgetText].filter(Boolean).join("\n"),
    lines: [
      ...items.slice(0, paidBack > 0 ? maxLines - 1 : maxLines).map((item) => ({ text: `${shortDate(item.date)} · ${item.counterpart || item.description}`, value: formatMoney(getOwnValue(item)), tone: "" })),
      ...(paidBack > 0 ? [{ text: "Devolvido por outras pessoas", value: `−${formatMoney(paidBack)}`, tone: "good" }] : []),
    ],
    empty: "Nenhum gasto registrado nos últimos 7 dias.",
    note: bank.isLinked ? (bank.syncedAt ? `Banco: ${formatSyncTime(bank.syncedAt)}` : "Banco ainda não atualizado") : "Lançamentos digitados",
  };
}

function buildPortfolioPage({ dividends, portfolio, today }) {
  const { crypto, items, market, marketDate } = portfolio;
  const main = market ?? crypto;
  const paying = [...dividends.today, ...dividends.upcoming].slice(0, 2)
    .map((item) => ({ text: `${item.assetLabel} paga ${item.paymentDate === today ? "hoje" : `em ${shortDate(item.paymentDate)}`}`, value: formatMoney(item.amount), tone: "good" }));
  return {
    title: !market && crypto ? "Cripto em 24 horas" : "Carteira",
    value: main ? formatPercent(main.percent) : "—", tone: toneOf(main?.change),
    detail: main ? [formatChange(main.change), market && crypto && `Cripto ${formatPercent(crypto.percent)}`].filter(Boolean).join(" · ") : "",
    lines: [...paying, ...items.map((item) => ({ text: item.ticker, value: formatPercent(item.percent), tone: toneOf(item.change) }))].slice(0, maxLines),
    empty: "Os preços não responderam agora.",
    note: market ? `Pregão de ${shortDate(marketDate)}` : "",
  };
}

function buildNewsPage(news) {
  return {
    title: "Notícias", value: "", tone: "", detail: "",
    lines: news.items.slice(0, maxLines).map((item) => ({ text: item.title, value: "", tone: "", source: `${item.tickers.join(", ")} · ${item.source}`, url: item.url })),
    empty: news.isStale ? "As notícias não responderam agora." : "Nenhuma notícia dos seus ativos nos últimos 3 dias.",
    note: "Google Notícias",
  };
}

/** As três páginas do widget, na ordem em que aparecem. */
export function buildWidget({ bank, dividends, news, portfolio, spending, today, week }) {
  return { version: 1, date: today, pages: [buildSpendingPage({ bank, spending, today, week }), buildPortfolioPage({ dividends, portfolio, today }), buildNewsPage(news)] };
}
