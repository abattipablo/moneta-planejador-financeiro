// Consultas públicas usadas pela carteira. O fetch chega por parâmetro para os testes simularem as respostas.
type Http = (input: string, init?: RequestInit) => Promise<Response>;
type Asset = { ticker: string; type: string };
type Dividend = { comDate: string; exDate: string | null; payDate: string | null; amount: number; kind: string };
type AssetData = {
  ticker: string; name: string | null; price: number | null;
  months: Record<string, number>; dividends: Dividend[];
  splits: { date: string; factor: number }[];
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const isoDate = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);
export const cryptoNames: Record<string, string> = {
  BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", USDT: "Tether", USDC: "USD Coin", BNB: "BNB", XRP: "XRP",
  ADA: "Cardano", DOGE: "Dogecoin", LTC: "Litecoin", LINK: "Chainlink", AVAX: "Avalanche", DOT: "Polkadot",
};

// deno-lint-ignore no-explicit-any
async function getJson(http: Http, url: URL | string, headers: Record<string, string> = {}): Promise<any> {
  const response = await http(String(url), {
    headers: { "User-Agent": "Mozilla/5.0 Moneta/1.0", Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json();
}

/** Preço, fechamentos mensais e proventos do Yahoo, desfazendo o ajuste por desdobramento. */
async function fromYahoo(http: Http, ticker: string, startDate: string): Promise<AssetData> {
  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}.SA`);
  // Alguns dias a mais garantem o pregão anterior ao primeiro provento.
  url.searchParams.set("period1", String(Date.parse(`${startDate}T00:00:00Z`) / 1000 - 10 * 86400));
  url.searchParams.set("period2", String(Math.floor(Date.now() / 1000) + 86400));
  url.searchParams.set("interval", "1d");
  url.searchParams.set("events", "div,splits");
  const result = (await getJson(http, url)).chart?.result?.[0];
  if (!result) throw new Error("Ativo não encontrado.");

  const splits = Object.values(result.events?.splits ?? {}) as { date: number; numerator: number; denominator: number }[];
  const factor = (date: string) => splits.reduce((total, split) => (
    split.denominator > 0 && isoDate(split.date) > date ? total * split.numerator / split.denominator : total
  ), 1);
  const days: string[] = (result.timestamp ?? []).map(isoDate);
  const closes: (number | null)[] = result.indicators?.quote?.[0]?.close ?? [];
  const months: Record<string, number> = {};
  days.forEach((date, index) => {
    const close = closes[index];
    if (typeof close === "number" && close > 0) months[date.slice(0, 7)] = Number((close * factor(date)).toFixed(6));
  });
  const dividends = (Object.values(result.events?.dividends ?? {}) as { date: number; amount: number }[]).flatMap((event) => {
    const exDate = isoDate(event.date);
    // A data-com é o último pregão antes de a cota ficar sem direito ao provento.
    const comDate = days.filter((date) => date < exDate).at(-1);
    return comDate && event.amount > 0
      ? [{ comDate, exDate, payDate: null, amount: Number((event.amount * factor(exDate)).toFixed(8)), kind: "" }] : [];
  });
  const price = Number(result.meta?.regularMarketPrice);
  return { ticker, name: result.meta?.longName ?? result.meta?.shortName ?? null, price: price > 0 ? price : null, months, dividends,
    splits: splits.filter((split) => split.denominator > 0 && split.numerator > 0)
      .map((split) => ({ date: isoDate(split.date), factor: split.numerator / split.denominator })),
  };
}

/** Proventos da brapi, com data-com e pagamento. Depende do plano: sem acesso, o mapa volta vazio. */
async function fromBrapi(http: Http, token: string | undefined, assets: Asset[], startDate: string) {
  const found = new Map<string, Dividend[]>();
  if (!token) return found;
  const groups: Record<string, string[]> = { stocks: [], fii: [], funds: [] };
  for (const { ticker, type } of assets) {
    groups[type === "Ações" ? "stocks" : type === "Fundos imobiliários" ? "fii" : "funds"].push(ticker);
  }
  // O plano gratuito permite uma requisição por vez.
  for (const [path, tickers] of Object.entries(groups)) {
    if (tickers.length === 0) continue;
    try {
      const data = await getJson(http, `https://brapi.dev/api/v2/${path}/dividends?symbols=${tickers.join(",")}`, { Authorization: `Bearer ${token}` });
      // deno-lint-ignore no-explicit-any
      const rows: any[] = Array.isArray(data.dividends) ? data.dividends
        // deno-lint-ignore no-explicit-any
        : (data.results ?? []).flatMap((item: any) => (item.data?.cashDividends ?? item.data?.dividends ?? [])
          // deno-lint-ignore no-explicit-any
          .map((row: any) => ({ ...row, symbol: item.requestedSymbol ?? item.symbol })));
      for (const row of rows) {
        const read = (value: unknown) => typeof value === "string" && datePattern.test(value.slice(0, 10)) ? value.slice(0, 10) : null;
        const comDate = read(row.lastDatePrior);
        const amount = Number(row.rawRate ?? row.rate);
        const label = String(row.label ?? "").toUpperCase();
        if (!comDate || comDate < startDate || !(amount > 0) || /AMORT|RESGATE|SUBSCRI/.test(label)) continue;
        found.set(row.symbol, [...found.get(row.symbol) ?? [], {
          comDate, exDate: read(row.exDate), payDate: read(row.paymentDate), amount,
          kind: /JCP|JRS|JUROS/.test(label) ? "JCP" : label.startsWith("DIVID") ? "Dividendo" : "Rendimento",
        }]);
      }
    } catch (error) {
      console.error("brapi dividends:", path, error instanceof Error ? error.message : error);
    }
  }
  return found;
}

async function binanceMonths(http: Http, symbol: string, startDate: string) {
  const url = new URL("https://data-api.binance.vision/api/v3/klines");
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("interval", "1M");
  url.searchParams.set("startTime", String(Date.parse(`${startDate.slice(0, 7)}-01T00:00:00Z`)));
  url.searchParams.set("limit", "1000");
  const rows = await getJson(http, url) as [number, string, string, string, string][];
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("Moeda não encontrada.");
  return Object.fromEntries(rows.map((row) => [new Date(row[0]).toISOString().slice(0, 7), Number(row[4])]));
}

/** Criptomoeda em reais. Sem par direto com o real, passa pelo dólar digital (USDT). */
async function fromBinance(http: Http, ticker: string, startDate: string): Promise<AssetData> {
  let months: Record<string, number>;
  try {
    months = await binanceMonths(http, `${ticker}BRL`, startDate);
  } catch {
    const [coin, dollar] = await Promise.all([
      binanceMonths(http, `${ticker}USDT`, startDate), binanceMonths(http, "USDTBRL", startDate),
    ]);
    months = Object.fromEntries(Object.entries(coin).filter(([month]) => dollar[month]).map(([month, price]) => [month, price * dollar[month]]));
  }
  return { ticker, name: cryptoNames[ticker] ?? ticker, price: months[Object.keys(months).sort().at(-1) ?? ""] ?? null, months, dividends: [], splits: [] };
}

export async function getAssets(http: Http, token: string | undefined, assets: Asset[], startDate: string) {
  const isCrypto = (asset: Asset) => asset.type === "Criptomoedas";
  const [dividends, results] = await Promise.all([
    fromBrapi(http, token, assets.filter((asset) => !isCrypto(asset)), startDate),
    Promise.allSettled(assets.map((asset) => isCrypto(asset)
      ? fromBinance(http, asset.ticker, startDate) : fromYahoo(http, asset.ticker, startDate))),
  ]);
  const errors: string[] = [];
  const found: AssetData[] = [];
  results.forEach((result, index) => {
    const { ticker } = assets[index];
    const official = dividends.get(ticker);
    if (result.status === "fulfilled") {
      found.push({ ...result.value, dividends: official ?? result.value.dividends.filter((item) => item.comDate >= startDate) });
      return;
    }
    errors.push(ticker);
    if (official) found.push({ ticker, name: null, price: null, months: {}, dividends: official, splits: [] });
  });
  return { assets: found, errors, updatedAt: new Date().toISOString() };
}

type Quote = { ticker: string; price: number; previous: number; weekAgo: number; date: string };

async function getStockQuote(http: Http, ticker: string): Promise<Quote> {
  const result = (await getJson(http, `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}.SA?range=1mo&interval=1d`)).chart?.result?.[0];
  const price = Number(result?.meta?.regularMarketPrice);
  const closes = ((result?.timestamp ?? []) as number[]).map((time, index) => ({ date: isoDate(time), close: result.indicators?.quote?.[0]?.close?.[index] }))
    .filter((item) => item.close > 0);
  // O horário da última negociação diz de que pregão é o preço: de manhã cedo e no fim de semana, é do anterior.
  const date = result?.meta?.regularMarketTime > 0 ? isoDate(result.meta.regularMarketTime) : closes.at(-1)?.date;
  const previous = closes.filter((item) => item.date < date!).at(-1)?.close;
  if (!(price > 0) || !date || !previous) throw new Error("Sem preço.");
  const weekStart = new Date(Date.parse(date) - 7 * 86400000).toISOString().slice(0, 10);
  return { ticker, price, previous, weekAgo: closes.filter((item) => item.date <= weekStart).at(-1)?.close ?? previous, date };
}

async function getCryptoQuote(http: Http, ticker: string): Promise<Quote> {
  const getHours = async (symbol: string) => {
    const rows = await getJson(http, `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=1h&limit=169`);
    if (!Array.isArray(rows) || rows.length < 25) throw new Error("Moeda não encontrada.");
    return rows.map((row) => Number(row[4]));
  };
  let closes: number[];
  try {
    closes = await getHours(`${ticker}BRL`);
  } catch {
    const [coin, dollar] = await Promise.all([getHours(`${ticker}USDT`), getHours("USDTBRL")]);
    const size = Math.min(coin.length, dollar.length);
    closes = coin.slice(-size).map((price, index) => price * dollar.slice(-size)[index]);
  }
  return { ticker, price: closes.at(-1)!, previous: closes.at(-25)!, weekAgo: closes[0], date: new Date().toISOString().slice(0, 10) };
}

/** Preço de agora, do pregão anterior (24 horas atrás, em cripto) e de sete dias atrás. Quem falhar fica de fora. */
export async function getQuotes(http: Http, assets: Asset[]) {
  const results = await Promise.allSettled(assets.map(({ ticker, type }) => (
    type === "Criptomoedas" ? getCryptoQuote(http, ticker) : getStockQuote(http, ticker)
  )));
  return results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
}

/** Data-com e pagamento publicados no Fundamentus. Vazio quando o site não responde. */
async function getPayouts(http: Http, { ticker, type }: Asset): Promise<Dividend[]> {
  const isFund = type === "Fundos imobiliários";
  if (!isFund && type !== "Ações") return [];
  try {
    const response = await http(`https://www.fundamentus.com.br/${isFund ? "fii_proventos" : "proventos"}.php?papel=${ticker}&tipo=2`, {
      headers: { "User-Agent": "Mozilla/5.0 Moneta/1.0" }, signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return [];
    const page = new TextDecoder("latin1").decode(await response.arrayBuffer());
    const toIso = (text = "") => /^\d{2}\/\d{2}\/\d{4}$/.test(text) ? text.split("/").reverse().join("-") : null;
    return [...page.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].flatMap((row) => {
      const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => cell[1].replace(/<[^>]*>/g, "").trim());
      const [date, value, label, payment, base] = isFund ? [cells[0], cells[3], cells[1], cells[2], "1"] : cells;
      const comDate = toIso(date);
      const amount = Number(value?.replaceAll(".", "").replace(",", ".")) / Number(base);
      if (!comDate || !(amount > 0) || !Number.isFinite(amount) || /AMORT|RESGATE|SUBSCRI/i.test(label)) return [];
      return [{ comDate, exDate: null, payDate: toIso(payment), amount, kind: /JRS|JCP|JUROS/i.test(label) ? "JCP" : isFund ? "Rendimento" : "Dividendo" }];
    });
  } catch {
    return [];
  }
}

/**
 * Troca a data estimada pela publicada nos proventos que ainda vão ser pagos e acrescenta os recém-anunciados.
 * Os já pagos ficam como estavam.
 */
export async function addUpcomingPayouts(http: Http, found: AssetData[], assets: Asset[], today: string) {
  const near = (first: string, second: string) => Math.abs(Date.parse(first) - Date.parse(second)) <= 3 * 86400000;
  await Promise.all(found.map(async (item) => {
    const asset = assets.find((row) => row.ticker === item.ticker);
    const rows = asset ? await getPayouts(http, asset) : [];
    const dates = new Set(rows.filter((row) => row.comDate >= today || (row.payDate ?? "") >= today).map((row) => row.comDate));
    if (dates.size === 0) return;
    item.dividends = [
      ...item.dividends.filter((old) => ![...dates].some((date) => near(date, old.comDate))),
      ...rows.filter((row) => dates.has(row.comDate)),
    ];
  }));
}

// Quantas ações formam cada unit. As contas da empresa vêm por ação e o preço, por unit.
const sharesPerUnit: Record<string, number> = { ALUP11: 3, BPAC11: 3, ENGI11: 5, KLBN11: 5, SANB11: 2, SAPR11: 5, TAEE11: 3 };

type Balance = { date: string; equity: number; profit: number; quarterProfit: number };

/** Lê os campos da página de um ativo no Fundamentus. O mesmo nome pode aparecer mais de uma vez. */
async function readDetails(http: Http, ticker: string) {
  const response = await http(`https://www.fundamentus.com.br/detalhes.php?papel=${ticker}`, {
    headers: { "User-Agent": "Mozilla/5.0 Moneta/1.0" }, signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const page = new TextDecoder("latin1").decode(await response.arrayBuffer());
  const cells = [...page.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((match) => match[1].replace(/<[^>]*>/g, "").trim().replace(/^\?/, ""));
  return (label: string) => cells.flatMap((cell, index) => cell === label ? [cells[index + 1] ?? ""] : []);
}

/** Setor e segmento de ações, e segmento de FIIs. Quem o site não conhece volta sem nada; quem falhar fica de fora. */
export async function getProfiles(http: Http, assets: Asset[]) {
  const listed = assets.filter(({ type }) => type === "Ações" || type === "Fundos imobiliários");
  const results = await Promise.allSettled(listed.map(async ({ ticker, type }) => {
    const read = await readDetails(http, ticker);
    const first = (label: string) => read(label)[0] || null;
    return type === "Ações"
      ? { ticker, sector: first("Setor"), segment: first("Subsetor") }
      : { ticker, sector: null, segment: first("Segmento") };
  }));
  return results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
}

/** Último balanço em reais no Fundamentus. Nulo quando o site não responde ou não traz os números. */
async function getLatestBalance(http: Http, ticker: string): Promise<Balance | null> {
  try {
    const read = await readDetails(http, ticker);
    const toNumber = (text = "") => /^-?[\d.]+(,\d+)?$/.test(text) ? Number(text.replaceAll(".", "").replace(",", ".")) : NaN;
    const date = (read("Últ balanço processado")[0] ?? "").split("/").reverse().join("-");
    const [profit, quarterProfit] = read("Lucro Líquido").map(toNumber);
    const equity = toNumber(read("Patrim. Líq")[0]);
    return datePattern.test(date) && [profit, quarterProfit, equity].every(Number.isFinite) ? { date, equity, profit, quarterProfit } : null;
  } catch {
    return null;
  }
}

const shiftQuarter = (date: string, quarters: number) => {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month + quarters * 3, 0)).toISOString().slice(0, 10);
};

/** Lucro por ano, patrimônio e quantidade de ações, em reais. */
export async function getFundamentals(http: Http, ticker: string) {
  // O lucro "CommonStockholders" deixa de fora a parte das ações preferenciais, então não serve aqui.
  const types = [
    "annualNetIncome", "annualOrdinarySharesNumber", "trailingNetIncome", "quarterlyNetIncome",
    "quarterlyStockholdersEquity", "quarterlyOrdinarySharesNumber", "quarterlyTreasurySharesNumber",
  ];
  const now = Math.floor(Date.now() / 1000);
  const url = new URL(`https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${ticker}.SA`);
  url.searchParams.set("symbol", `${ticker}.SA`);
  url.searchParams.set("type", types.join(","));
  url.searchParams.set("period1", String(now - 7 * 365 * 86400));
  url.searchParams.set("period2", String(now));
  const found: Record<string, { date: string; value: number; currency: string }[]> = {};
  const [data, balance] = await Promise.all([getJson(http, url), getLatestBalance(http, ticker)]);
  // deno-lint-ignore no-explicit-any
  for (const item of (data.timeseries?.result ?? []) as any[]) {
    const type = item.meta?.type?.[0];
    // deno-lint-ignore no-explicit-any
    found[type] = (item[type] ?? []).filter((row: any) => typeof row?.reportedValue?.raw === "number")
      // deno-lint-ignore no-explicit-any
      .map((row: any) => ({ date: row.asOfDate, value: row.reportedValue.raw, currency: row.currencyCode ?? "BRL" }))
      .sort((first: { date: string }, second: { date: string }) => first.date.localeCompare(second.date));
  }
  const profits = found.annualNetIncome ?? [];
  if (profits.length === 0) throw new Error("Não encontrei os lucros dessa empresa.");

  // Algumas empresas, como Petrobras e Vale, publicam em dólar.
  const currency = profits.at(-1)!.currency;
  let rate = 1;
  if (currency !== "BRL") {
    const quote = await getJson(http, `https://query1.finance.yahoo.com/v8/finance/chart/${currency}BRL=X?range=5d&interval=1d`);
    rate = Number(quote.chart?.result?.[0]?.meta?.regularMarketPrice);
    if (!(rate > 0)) throw new Error("Não consegui o câmbio para converter os lucros.");
  }
  const unit = sharesPerUnit[ticker] ?? 1;
  const hasUnknownUnit = ticker.endsWith("11") && !sharesPerUnit[ticker];
  const last = (type: string) => found[type]?.at(-1)?.value ?? null;
  const toUnits = (shares: number | null) => shares === null || hasUnknownUnit ? null : shares / unit;
  const toReais = (value: number | null) => value === null ? null : value * rate;
  const trailing = found.trailingNetIncome?.at(-1);
  let trailingProfit = toReais(trailing?.value ?? null);
  let equity = toReais(last("quarterlyStockholdersEquity"));
  let equityDate = found.quarterlyStockholdersEquity?.at(-1)?.date ?? null;
  let source = "Yahoo Finance";
  // O Yahoo às vezes atrasa um trimestre e, para quem publica em dólar, exigiria converter pelo câmbio de hoje.
  if (balance && (currency !== "BRL" || !equityDate || balance.date > equityDate)) {
    const yearAgo = found.quarterlyNetIncome?.find((row) => row.date === shiftQuarter(balance.date, -4));
    const canRoll = currency === "BRL" && yearAgo && trailing?.date === shiftQuarter(balance.date, -1);
    // Trocar só o trimestre que falta é mais fiel do que o total de 12 meses do Fundamentus, que às vezes mistura critérios.
    if (canRoll) trailingProfit = trailing.value - yearAgo.value + balance.quarterProfit;
    else if (currency !== "BRL" || trailing?.date !== balance.date) trailingProfit = balance.profit;
    equity = balance.equity;
    equityDate = balance.date;
    source = "Yahoo Finance e Fundamentus";
  }
  const sharesByYear = new Map((found.annualOrdinarySharesNumber ?? []).map((row) => [row.date.slice(0, 4), row.value]));
  return {
    ticker, currency, unit, hasUnknownUnit,
    years: profits.map((row) => ({
      year: Number(row.date.slice(0, 4)), profit: row.value * rate, shares: toUnits(sharesByYear.get(row.date.slice(0, 4)) ?? null),
    })),
    trailingProfit, equity, equityDate, source,
    shares: toUnits(last("quarterlyOrdinarySharesNumber")),
    treasuryShares: toUnits(last("quarterlyTreasurySharesNumber")),
  };
}

const treasuryUrl = "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv";
type Bond = { title: string; maturity: string; date: string };
const bondKey = (title: string, maturity: string) => `${title}|${maturity}`;

/** Títulos à venda e preço em cada compra. O arquivo vem do dia mais novo ao mais antigo, então a leitura para cedo. */
export async function getTreasury(http: Http, bonds: Bond[]) {
  const response = await http(treasuryUrl, { headers: { "User-Agent": "Mozilla/5.0 Moneta/1.0" }, signal: AbortSignal.timeout(50000) });
  if (!response.ok || !response.body) throw new Error("O Tesouro não respondeu.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("latin1");
  const number = (value: string) => Number(value?.replace(",", "."));
  const toIso = (value: string) => value?.split("/").reverse().join("-");
  const titles: { title: string; maturity: string; rate: number; price: number }[] = [];
  const latest = new Map<string, number>();
  const pending = new Set(bonds);
  const prices: (Bond & { buy: number; now: number })[] = [];
  let newest = "";
  let rest = "";
  reading: for (;;) {
    const { done, value } = await reader.read();
    const lines = (rest + (value ? decoder.decode(value, { stream: true }) : "")).split(/\r?\n/);
    rest = done ? "" : lines.pop() ?? "";
    for (const line of lines) {
      const [title, dueDate, baseDate, rate, , buyPrice, sellPrice] = line.split(";");
      const date = toIso(baseDate);
      if (!datePattern.test(date ?? "")) continue;
      newest ||= date;
      const maturity = toIso(dueDate);
      const buy = number(buyPrice) || number(sellPrice);
      if (date === newest) {
        titles.push({ title, maturity, rate: number(rate), price: buy });
        latest.set(bondKey(title, maturity), number(sellPrice) || buy);
      } else if (pending.size === 0) break reading;
      for (const bond of pending) {
        if (bond.title !== title || bond.maturity !== maturity || date > bond.date || !(buy > 0)) continue;
        const now = latest.get(bondKey(title, maturity));
        if (now) prices.push({ ...bond, buy, now });
        pending.delete(bond);
      }
    }
    if (done) break;
  }
  await reader.cancel().catch(() => {});
  return { titles, prices, date: newest };
}

async function getSeries(http: Http, code: number, startDate: string) {
  // O Banco Central limita séries diárias a dez anos por consulta.
  const oldest = new Date();
  oldest.setUTCFullYear(oldest.getUTCFullYear() - 10);
  oldest.setUTCDate(oldest.getUTCDate() + 2);
  const start = [startDate, oldest.toISOString().slice(0, 10)].sort().at(-1)!;
  const url = new URL(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados`);
  url.searchParams.set("formato", "json");
  url.searchParams.set("dataInicial", start.split("-").reverse().join("/"));
  url.searchParams.set("dataFinal", new Date().toISOString().slice(0, 10).split("-").reverse().join("/"));
  const rows = await getJson(http, url) as { data: string; valor: string }[];
  return rows.map((row) => [row.data.split("/").reverse().join("-"), Number(row.valor)]);
}

/** CDI diário e IPCA mensal, em % no período. */
export async function getRates(http: Http, startDate: string) {
  const [cdi, ipca] = await Promise.all([
    getSeries(http, 12, startDate), getSeries(http, 433, `${startDate.slice(0, 7)}-01`),
  ]);
  return { cdi, ipca };
}

/** Confere o pedido antes de usar qualquer valor em endereços externos. */
export function readAssets(value: unknown): Asset[] {
  return (Array.isArray(value) ? value : []).filter((item) => (
    typeof item?.type === "string" && typeof item.ticker === "string" &&
    (item.type === "Criptomoedas" ? /^[A-Z0-9]{2,10}$/ : /^[A-Z0-9]{4,12}$/).test(item.ticker)
  )).slice(0, 10);
}

export function readBonds(value: unknown): Bond[] {
  return (Array.isArray(value) ? value : []).filter((item) => (
    typeof item?.title === "string" && datePattern.test(item.maturity) && datePattern.test(item.date)
  )).slice(0, 60);
}

export const readStart = (value: unknown) => typeof value === "string" && datePattern.test(value) ? value : "2015-01-01";
