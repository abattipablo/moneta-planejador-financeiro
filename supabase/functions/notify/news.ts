// Manchetes do Google Notícias por ativo. Tudo o que vem de lá é texto de terceiros: só é lido, conferido e cortado.
import { normalizeText } from "../../../src/lib/finance.js";
import { cryptoNames } from "../market-data/sources.ts";

type Http = (input: string, init?: RequestInit) => Promise<Response>;
type Asset = { ticker: string; type: string };
export type NewsItem = { title: string; source: string; url: string; publishedAt: string };
export type NewsRow = { ticker: string; items: NewsItem[]; fetched_at: string | null; tried_at: string | null };
export type NewsStore = { load: (tickers: string[]) => Promise<NewsRow[]>; save: (rows: Partial<NewsRow>[]) => Promise<unknown> };

const freshAge = 2 * 3600_000;
const retryAge = 10 * 60_000;
const newsAge = 3 * 86400_000;
const groupSize = 5;
const cryptoWords = /\b(cripto\w*|token|blockchain|altcoins?|moedas? digita\w+|binance|bitcoin)\b/;
// Nomes que também querem dizer outra coisa: avalanche de neve e Banco do Nordeste.
const ambiguous = new Set(["AVAX", "BNB"]);

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text: string) => text.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
  .replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|(\w+));/gi, (match, decimal, hex, name) => {
    if (name) return entities[name.toLowerCase()] ?? match;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
// Sem caracteres de controle nem os que invertem a direção do texto.
const clean = (text: string, limit: number) => decode(text).replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, limit);

export function readNews(xml: string): NewsItem[] {
  if (!/<rss[\s>]/.test(xml.slice(0, 500))) throw new Error("O Google Notícias respondeu em outro formato.");
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const read = (tag: string) => item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))?.[1] ?? "";
    const source = clean(read("source"), 60);
    const full = clean(read("title"), 300);
    const title = source && full.endsWith(` - ${source}`) ? full.slice(0, -source.length - 3) : full;
    const url = decode(read("link")).trim();
    const date = Date.parse(read("pubDate"));
    if (!title || !source || !url.startsWith("https://news.google.com/") || Number.isNaN(date)) return [];
    return [{ title: title.slice(0, 200), source, url, publishedAt: new Date(date).toISOString() }];
  });
}

const cryptoName = (ticker: string) => cryptoNames[ticker] ?? null;

/** A manchete precisa citar o ativo. PETR3 vale para quem tem PETR4, porque a empresa é a mesma. */
export function isAbout(title: string, { ticker, type }: Asset) {
  const text = normalizeText(title);
  // Páginas fixas de cotação aparecem na busca como se fossem notícia.
  if (/^cotacao\b|\bcotacao e dividendos\b|\btempo real\b|\bao vivo\b/.test(text)) return false;
  const has = (word: string) => new RegExp(`(?<![a-z0-9])${normalizeText(word)}(?![a-z0-9])`).test(text);
  if (type !== "Criptomoedas") return new RegExp(`(?<![a-z0-9])${ticker.slice(0, 4).toLowerCase()}\\d{1,2}(?![a-z0-9])`).test(text);
  const name = cryptoName(ticker);
  if (name && !ambiguous.has(ticker)) return has(name);
  return (has(ticker) || (name !== null && has(name))) && cryptoWords.test(text);
}

const words = (title: string) => new Set(normalizeText(title).split(/[^a-z0-9]+/).filter((word: string) => word.length > 2));
function isSameStory(first: Set<string>, second: Set<string>) {
  const shared = [...first].filter((word) => second.has(word)).length;
  return shared > 0 && shared / (first.size + second.size - shared) >= 0.6;
}

/** Junta as manchetes de todos os ativos, da mais nova para a mais antiga, sem repetir a mesma história. */
export function mergeNews(rows: Pick<NewsRow, "ticker" | "items">[], now: number, { perAsset = 3, limit = 12 } = {}) {
  const all = rows.flatMap(({ items, ticker }) => items.map((item) => ({ ...item, ticker })))
    .filter((item) => now - Date.parse(item.publishedAt) < newsAge && Date.parse(item.publishedAt) < now + 3600_000)
    .sort((first, second) => second.publishedAt.localeCompare(first.publishedAt));
  const stories: { item: NewsItem; tickers: string[]; words: Set<string> }[] = [];
  for (const { ticker, ...item } of all) {
    const own = words(item.title);
    const known = stories.find((story) => story.item.url === item.url || isSameStory(story.words, own));
    if (!known) stories.push({ item, tickers: [ticker], words: own });
    else if (!known.tickers.includes(ticker)) known.tickers.push(ticker);
  }
  // Cada ativo garante a sua mais recente antes de os mais falados ocuparem as vagas.
  const counts = new Map<string, number>();
  return stories.flatMap((story) => {
    const turn = Math.min(...story.tickers.map((ticker) => counts.get(ticker) ?? 0));
    if (turn >= perAsset) return [];
    for (const ticker of story.tickers) counts.set(ticker, (counts.get(ticker) ?? 0) + 1);
    return [{ ...story, turn }];
  }).sort((first, second) => first.turn - second.turn).slice(0, limit)
    .sort((first, second) => second.item.publishedAt.localeCompare(first.item.publishedAt))
    .map(({ item, tickers }) => ({ ...item, tickers }));
}

const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

async function search(http: Http, assets: Asset[], wait: number) {
  const terms = assets.map(({ ticker, type }) => {
    if (type !== "Criptomoedas") return `"${ticker}"`;
    const name = cryptoName(ticker);
    return name && !ambiguous.has(ticker) ? `"${name}"` : `"${name ?? ticker}" cripto`;
  });
  const url = new URL("https://news.google.com/rss/search");
  url.searchParams.set("q", `${terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0]} when:3d`);
  url.searchParams.set("hl", "pt-BR");
  url.searchParams.set("gl", "BR");
  url.searchParams.set("ceid", "BR:pt-419");
  for (let attempt = 1; ; attempt += 1) {
    const response = await http(String(url), {
      headers: { "User-Agent": "Mozilla/5.0 Moneta/1.0" }, signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return readNews(await response.text());
    // O Google recusa consultas seguidas de vez em quando; uma segunda tentativa costuma bastar.
    if (attempt === 2 || ![429, 503].includes(response.status)) throw new Error(`Google Notícias: HTTP ${response.status}`);
    await pause(wait);
  }
}

function groupAssets(assets: Asset[]) {
  const isAlone = ({ ticker, type }: Asset) => type === "Criptomoedas" && (ambiguous.has(ticker) || !cryptoName(ticker));
  const shared = assets.filter((asset) => !isAlone(asset));
  const groups = assets.filter(isAlone).map((asset) => [asset]);
  for (let index = 0; index < shared.length; index += groupSize) groups.push(shared.slice(index, index + groupSize));
  return groups;
}

/** Lê o que está guardado e só consulta o Google para os ativos com mais de duas horas. Na falha, usa o que já havia. */
export async function getNews(http: Http, store: NewsStore, assets: Asset[], { now = Date.now(), wait = 1500 } = {}) {
  if (assets.length === 0) return { items: [], updatedAt: null, isStale: false };
  const rows = new Map((await store.load(assets.map((item) => item.ticker))).map((row) => [row.ticker, row]));
  const isFresh = (ticker: string) => now - Date.parse(rows.get(ticker)?.fetched_at ?? "") < freshAge;
  const pending = assets.filter(({ ticker }) => !isFresh(ticker) && !(now - Date.parse(rows.get(ticker)?.tried_at ?? "") < retryAge))
    // Se o Google parar de responder no meio, os que ficaram sem busca são os primeiros da próxima vez.
    .sort((first, second) => (rows.get(first.ticker)?.fetched_at ?? "").localeCompare(rows.get(second.ticker)?.fetched_at ?? ""));
  const time = new Date(now).toISOString();
  let failed = false;
  for (const [index, group] of groupAssets(pending).entries()) {
    if (!failed) {
      try {
        if (index > 0) await pause(wait / 3);
        const found = await search(http, group, wait);
        const updated = group.map((asset) => ({
          ticker: asset.ticker, fetched_at: time, tried_at: time,
          items: found.filter((item) => isAbout(item.title, asset))
            .sort((first, second) => second.publishedAt.localeCompare(first.publishedAt)).slice(0, 10),
        }));
        for (const row of updated) rows.set(row.ticker, row);
        await store.save(updated);
        continue;
      } catch (error) {
        console.error("news:", error instanceof Error ? error.message : error);
        failed = true;
      }
    }
    // Marca a tentativa para não insistir enquanto o Google estiver recusando.
    await store.save(group.map(({ ticker }) => ({ ticker, tried_at: time }))).catch(() => {});
  }
  const own = assets.flatMap(({ ticker }) => rows.get(ticker) ?? []);
  return {
    items: mergeNews(own, now), isStale: assets.some(({ ticker }) => !isFresh(ticker)),
    updatedAt: own.map((row) => row.fetched_at).filter(Boolean).sort()[0] ?? null,
  };
}
