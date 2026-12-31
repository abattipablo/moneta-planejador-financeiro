import { formatSyncTime } from "./daySummary.js";
import { formatDate, formatMoney, getOwnValue } from "./finance.js";

// `from` e `to` são as horas de Brasília em que o resumo pode sair. Depois da primeira, só sai se as anteriores falharam.
export const digestKinds = [
  { key: "digestMorning", label: "Resumo da manhã", description: "Notícias, variação e proventos do dia. Todo dia, às 8h.", from: 8, to: 11 },
  { key: "digestEvening", label: "Resumo da noite", description: "Quanto você gastou hoje e o que resta do orçamento. Todo dia, às 20h.", from: 20, to: 22, syncAge: 30 },
  { key: "digestWeekly", label: "Resumo de domingo", description: "Gastos da semana, carteira e o que vence nos próximos dias. Domingo, às 9h.", from: 9, to: 12, weekday: 0, syncAge: 180 },
];

/** Dia, hora e dia da semana em Brasília. O servidor roda em outro fuso. */
export function getBrasiliaTime(now = new Date()) {
  const format = (locale, options) => new Intl.DateTimeFormat(locale, { timeZone: "America/Sao_Paulo", ...options }).format(now);
  const date = format("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });
  return { date, hour: Number(format("en-GB", { hour: "2-digit", hourCycle: "h23" })), weekday: new Date(`${date}T12:00:00Z`).getUTCDay() };
}

export const digestKey = (kind, date) => `digest:${kind}:${date}`;

/** Resumos que devem sair agora: ligados, dentro do horário e ainda não enviados. */
export function getDueDigests({ settings, sent, time }) {
  return digestKinds.filter((kind) => (
    settings[kind.key] && time.hour >= kind.from && time.hour <= kind.to &&
    (kind.weekday === undefined || kind.weekday === time.weekday) && !sent.has(digestKey(kind.key, time.date))
  )).map((kind) => ({ ...kind, isLastTry: time.hour === kind.to }));
}

const shortDate = (date) => formatDate(date, { day: "2-digit", month: "2-digit" });
export const formatPercent = (value) => {
  const text = Math.abs(value).toFixed(1).replace(".", ",");
  return `${text === "0,0" ? "" : value > 0 ? "+" : "−"}${text}%`;
};
const join = (items, limit, write) => items.slice(0, limit).map(write).join(" · ") + (items.length > limit ? ` e mais ${items.length - limit}` : "");
const message = (title, lines) => ({ title, body: lines.filter(Boolean).join("\n").slice(0, 900), page: "Hoje" });

function describeChange({ crypto, market }) {
  return [market && `Carteira ${formatPercent(market.percent)}`, crypto && `Cripto ${formatPercent(crypto.percent)}`].filter(Boolean).join(" · ");
}

/** `bank` é nulo quando está tudo em dia. */
const describeBank = (bank) => bank && (bank.syncedAt
  ? `Banco sem atualização completa desde ${formatSyncTime(bank.syncedAt)}.` : "O banco ainda não foi atualizado.");

/** Nulo quando não há nada para contar. */
export function buildMorningDigest({ dividends, news, portfolio, today }) {
  const change = describeChange(portfolio);
  if (!change && dividends.today.length === 0 && news.items.length === 0) return null;
  return message(change ? `Bom dia! ${change}` : "Bom dia! Seu resumo de hoje", [
    portfolio.items.length > 0 && `${portfolio.marketDate && portfolio.marketDate !== today ? `Pregão de ${shortDate(portfolio.marketDate)}: ` : ""}${
      join(portfolio.items, 3, (item) => `${item.ticker} ${formatPercent(item.percent)}`)}`,
    dividends.today.length > 0 && `Proventos hoje: ${join(dividends.today, 3, (item) => `${item.assetLabel} ${formatMoney(item.amount)}`)}`,
    ...news.items.slice(0, 2).map((item) => `${item.title} (${item.source})`),
    news.items.length === 0 && news.isStale && "As notícias não responderam agora.",
  ]);
}

export function buildEveningDigest({ bank, spending }) {
  const { budget, paidBack, total } = spending;
  const items = spending.items.filter((item) => getOwnValue(item) > 0);
  return message(items.length > 0 ? `Gastos de hoje: ${formatMoney(total)}` : "Nenhum gasto registrado hoje", [
    items.length > 0 && join(items, 3, (item) => `${item.counterpart || item.description} ${formatMoney(getOwnValue(item))}`),
    paidBack > 0 && `Já descontados ${formatMoney(paidBack)} que outras pessoas devolveram.`,
    budget && (budget.left >= 0
      ? `Restam ${formatMoney(budget.left)} de ${formatMoney(budget.limit)} nos orçamentos do mês.`
      : `Os orçamentos do mês passaram em ${formatMoney(-budget.left)}.`),
    describeBank(bank),
  ]);
}

export function buildWeeklyDigest({ bank, portfolio, week }) {
  const difference = week.total - week.previous;
  return message(`Sua semana: ${formatMoney(week.total)} em gastos`, [
    `${shortDate(week.start)} a ${shortDate(week.end)}: ${Math.abs(difference) < 0.01 ? "igual à semana anterior."
      : `${formatMoney(Math.abs(difference))} ${difference > 0 ? "a mais" : "a menos"} que na anterior.`}`,
    portfolio.items.length > 0 && `Em 7 dias: ${describeChange(portfolio)}`,
    week.upcoming.length > 0 ? `Vence em breve: ${join(week.upcoming, 3, (item) => `${item.name} ${formatMoney(item.amount)} em ${shortDate(item.date)}`)}`
      : "Nada vence nos próximos 7 dias.",
    describeBank(bank),
  ]);
}
