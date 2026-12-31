import assert from "node:assert/strict";
import test from "node:test";
import { getQuotes } from "../supabase/functions/market-data/sources.ts";
import { getNews, isAbout, mergeNews, readNews } from "../supabase/functions/notify/news.ts";

const now = Date.parse("2026-12-30T12:00:00Z");
const item = (title, { source = "Jornal", date = "Wed, 30 Dec 2026 10:00:00 GMT", link = `https://news.google.com/rss/articles/${encodeURIComponent(title)}` } = {}) =>
  `<item><title>${title} - ${source}</title><link>${link}</link><pubDate>${date}</pubDate><source url="https://x.com">${source}</source></item>`;
const rss = (...items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Busca</title>${items.join("")}</channel></rss>`;
const stock = (ticker) => ({ ticker, type: "Ações" });
const coin = (ticker) => ({ ticker, type: "Criptomoedas" });

function createStore(rows = []) {
  const saved = new Map(rows.map((row) => [row.ticker, row]));
  return {
    saved, load: async (tickers) => tickers.flatMap((ticker) => saved.get(ticker) ?? []),
    save: async (list) => list.forEach((row) => saved.set(row.ticker, { items: [], fetched_at: null, ...saved.get(row.ticker), ...row })),
  };
}

test("lê a manchete como texto e recusa link de fora do Google", () => {
  const [first, ...others] = readNews(rss(
    item("PETR4 &amp;lt;b&amp;gt; &quot;sobe&quot;&#8238; 5%", { source: "A &amp; B - C" }), item("Falso", { link: "javascript:alert(1)" }),
    item("Outro", { link: "https://exemplo.com/" }), item("Sem data", { date: "ontem" }),
  ));
  assert.equal(others.length, 0);
  assert.equal(first.title, 'PETR4 &lt;b&gt; "sobe" 5%');
  assert.equal(first.source, "A & B - C");
  assert.throws(() => readNews("<html>Too many requests</html>"));
});

test("só vale notícia que cita o ativo", () => {
  assert.equal(isAbout("Petrobras (PETR3; PETR4) conclui compra", stock("PETR4")), true);
  assert.equal(isAbout("Petrobras (PETR3) conclui compra", stock("PETR4")), true);
  assert.equal(isAbout("Nasce Mariah, filha de jogador", stock("ITSA4")), false);
  assert.equal(isAbout("PETR4 (Petrobras PN): cotação e dividendos", stock("PETR4")), false);
  assert.equal(isAbout("HGLG11 confirma dividendos", { ticker: "HGLG11", type: "Fundos imobiliários" }), true);
  assert.equal(isAbout("HGLG113 não existe", { ticker: "HGLG11", type: "Fundos imobiliários" }), false);
  assert.equal(isAbout("Bitcoin sobe 5%", coin("BTC")), true);
  assert.equal(isAbout("Avalanche fecha estrada nos Alpes", coin("AVAX")), false);
  assert.equal(isAbout("Avalanche lidera alta entre criptomoedas", coin("AVAX")), true);
  assert.equal(isAbout("BNB abre concurso no Nordeste", coin("BNB")), false);
});

test("junta a mesma história, limita por ativo e descarta as antigas", () => {
  const story = (title, hour, url = title) => ({ title, source: "J", url, publishedAt: `2026-12-30T${hour}:00:00.000Z` });
  const merged = mergeNews([
    { ticker: "AAAA3", items: [story("AAAA3 e BBBB3 anunciam fusão bilionária", "09"), story("AAAA3 um dois tres", "08"), story("Lucro de AAAA3 dobra", "07"), story("Quarta sobre AAAA3 hoje", "06"), { ...story("AAAA3 velha", "05"), publishedAt: "2026-12-20T05:00:00.000Z" }] },
    { ticker: "BBBB3", items: [story("AAAA3 e BBBB3 anunciam fusão bilionária", "09"), story("AAAA3 e BBBB3 anunciam a fusão bilionária", "08", "outro")] },
  ], now);
  assert.deepEqual(merged.map((row) => row.title), ["AAAA3 e BBBB3 anunciam fusão bilionária", "AAAA3 um dois tres", "Lucro de AAAA3 dobra"]);
  assert.deepEqual(merged[0].tickers, ["AAAA3", "BBBB3"]);
  const busy = { ticker: "AAAA3", items: [story("AAAA3 sobe forte", "11"), story("Lucro de AAAA3 dobra", "10")] };
  const quiet = { ticker: "CCCC3", items: [story("CCCC3 paga dividendo", "01")] };
  assert.deepEqual(mergeNews([busy, quiet], now, { limit: 2 }).map((row) => row.tickers[0]), ["AAAA3", "CCCC3"]);
});

test("consulta em grupo, guarda e não repete antes de duas horas", async () => {
  const store = createStore();
  const queries = [];
  const http = async (url) => {
    queries.push(new URL(url).searchParams.get("q"));
    return new Response(rss(item("AAAA3 sobe"), item("BBBB3 cai"), item("Nada a ver")));
  };
  const first = await getNews(http, store, [stock("AAAA3"), stock("BBBB3")], { now, wait: 0 });
  assert.deepEqual(queries, ['("AAAA3" OR "BBBB3") when:3d']);
  assert.deepEqual(first.items.map((row) => row.tickers), [["AAAA3"], ["BBBB3"]]);
  assert.equal(first.isStale, false);
  await getNews(http, store, [stock("AAAA3"), stock("BBBB3")], { now: now + 3600_000, wait: 0 });
  assert.equal(queries.length, 1);
  await getNews(http, store, [stock("AAAA3")], { now: now + 3 * 3600_000, wait: 0 });
  assert.equal(queries.length, 2);
});

test("com o Google recusando, usa o que estava guardado e não insiste", async () => {
  const old = { ticker: "AAAA3", fetched_at: "2026-12-30T06:00:00.000Z", tried_at: "2026-12-30T06:00:00.000Z", items: [{ title: "AAAA3 sobe", source: "J", url: "https://news.google.com/1", publishedAt: "2026-12-30T05:00:00.000Z" }] };
  const store = createStore([old]);
  let calls = 0;
  const http = async () => { calls += 1; return new Response("", { status: 429 }); };
  const assets = ["AAAA3", "BBBB3", "CCCC3", "DDDD3", "EEEE3", "FFFF3"].map(stock);
  const result = await getNews(http, store, assets, { now, wait: 0 });
  assert.deepEqual([result.items.length, result.isStale, calls], [1, true, 2]);
  assert.equal(store.saved.get("AAAA3").fetched_at, old.fetched_at);
  await getNews(http, store, assets, { now: now + 60_000, wait: 0 });
  assert.equal(calls, 2);
});

test("quem ficou sem busca vem primeiro na próxima vez", async () => {
  const store = createStore();
  const assets = Array.from({ length: 12 }, (_, index) => stock(`AAA${String.fromCharCode(65 + index)}3`));
  const queries = [];
  let limit = 1;
  const http = async (url) => {
    if (queries.length >= limit) return new Response("", { status: 429 });
    queries.push(new URL(url).searchParams.get("q"));
    return new Response(rss());
  };
  assert.equal((await getNews(http, store, assets, { now, wait: 0 })).isStale, true);
  limit = 2;
  // Três horas depois todos estão vencidos, mas os cinco já buscados vão para o fim da fila.
  await getNews(http, store, assets, { now: now + 3 * 3600_000, wait: 0 });
  assert.match(queries[0], /AAAA3/);
  assert.match(queries[1], /AAAF3.*AAAJ3/);
});

test("variação usa o pregão anterior e a semana, e cripto sem par em real passa pelo dólar", async () => {
  const seconds = (date) => Date.parse(`${date}T13:00:00Z`) / 1000;
  const days = ["2026-12-21", "2026-12-22", "2026-12-28", "2026-12-29"];
  const chart = { chart: { result: [{ meta: { regularMarketPrice: 12, regularMarketTime: seconds("2026-12-29") }, timestamp: days.map(seconds), indicators: { quote: [{ close: [8, 9, 10, 12] }] } }] } };
  const hours = (price) => Array.from({ length: 169 }, (_, index) => [0, "", "", "", String(index < 168 ? price : price * 2)]);
  const http = async (url) => {
    if (url.includes("AAAA3")) return Response.json(chart);
    if (url.includes("symbol=SOLUSDT")) return Response.json(hours(10));
    if (url.includes("symbol=USDTBRL")) return Response.json(hours(5));
    return new Response("", { status: 400 });
  };
  const [first, second, ...others] = await getQuotes(http, [stock("AAAA3"), coin("SOL"), stock("ZZZZ3")]);
  assert.deepEqual(first, { ticker: "AAAA3", price: 12, previous: 10, weekAgo: 9, date: "2026-12-29" });
  assert.deepEqual([second.price, second.previous, second.weekAgo], [200, 50, 50]);
  assert.equal(others.length, 0);
});
