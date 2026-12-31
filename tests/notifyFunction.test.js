import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createECDH, createDecipheriv, hkdfSync } from "node:crypto";
import test from "node:test";
import { createNotifyHandler } from "../supabase/functions/notify/handler.ts";
import { createVapidKeys, toBase64Url } from "../supabase/functions/notify/push.ts";

const userId = "u1";
const vapid = await createVapidKeys();
const phone = createECDH("prime256v1");
phone.generateKeys();
const auth = Buffer.alloc(16, 7);

/** Abre a mensagem como o celular abriria. */
function openPush(body) {
  const data = Buffer.from(body);
  const [salt, server] = [data.subarray(0, 16), data.subarray(21, 86)];
  const derive = (secret, salted, info, size) => Buffer.from(hkdfSync("sha256", secret, salted, info, size));
  const secret = derive(phone.computeSecret(server), auth, Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), server]), 32);
  const decipher = createDecipheriv("aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
  decipher.setAuthTag(data.subarray(-16));
  const text = Buffer.concat([decipher.update(data.subarray(86, -16)), decipher.final()]);
  return JSON.parse(text.subarray(0, -1).toString());
}

function createWorld({ time, bank = "ok", news = "ok", quotes = "ok", settings = {}, purchases = [], devices = 1, metadata = {}, saved = [] }) {
  const world = {
    time: Date.parse(time), bank, news, quotes, push: 201, log: new Set(), cache: new Map(), pushes: [], calls: [],
    account: { id: "a1", name: "Conta", type: "Conta corrente", opening_balance: 0, bank_id: "b1", bank_info: null, bank_synced_at: "2026-12-29T17:05:00Z" },
    transactions: [...saved],
  };
  const off = { targets: false, dividends: false, bills: false, budgets: false };
  const user = { id: userId, email: "dono@exemplo.com", email_confirmed_at: "2026-01-01", user_metadata: { ...metadata, notifications: { ...off, ...settings } } };
  const tables = {
    notification_config: () => [{ cron_secret: "segredo", vapid, function_url: "https://db.test/functions/v1/notify" }],
    push_subscriptions: () => Array.from({ length: devices }, (_, index) => ({ user_id: userId, endpoint: `https://fcm.googleapis.com/${index}`, p256dh: toBase64Url(phone.getPublicKey()), auth: toBase64Url(auth) })),
    accounts: () => [world.account],
    transactions: () => world.transactions,
    budgets: () => [{ id: 1, category: "Outros", month: "2026-12-01", limit_amount: 1000 }],
    investments: () => [{ id: "i1", ticker: "AAAA3", type: "Ações" }],
    investment_operations: () => [{ id: "o1", investment_id: "i1", operation_type: "buy", quantity: 10, operation_date: "2026-01-02" }],
    notification_log: () => [...world.log].map((key) => ({ key })),
    news_cache: () => [...world.cache.values()],
  };
  async function http(input, init = {}) {
    const url = new URL(input);
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    world.calls.push(`${init.method ?? "GET"} ${url.hostname}${url.pathname}`);
    if (url.hostname === "fcm.googleapis.com") {
      if (world.push === 201) world.pushes.push(openPush(body));
      return new Response(null, { status: world.push });
    }
    if (url.hostname === "moneta-pocket-api.onrender.com") {
      if (world.bank !== "ok") throw new Error("dormindo");
      return Response.json({ accounts: [{ id: "b1", name: "Conta", balance: 10000, transactions: purchases }], cards: [] });
    }
    if (url.hostname === "news.google.com") {
      if (world.news !== "ok") return new Response("", { status: 500 });
      const date = new Date(world.time - 3600_000).toUTCString();
      return new Response(`<rss><item><title>AAAA3 lucra mais - Jornal</title><link>https://news.google.com/1</link><pubDate>${date}</pubDate><source>Jornal</source></item></rss>`);
    }
    if (url.hostname === "query1.finance.yahoo.com") {
      if (world.quotes !== "ok") return new Response("", { status: 500 });
      const days = ["2026-12-28", "2026-12-29"].map((date) => Date.parse(`${date}T13:00:00Z`) / 1000);
      return Response.json({ chart: { result: [{ meta: { regularMarketPrice: 11, regularMarketTime: days[1] }, timestamp: days, indicators: { quote: [{ close: [10, 11] }] } }] } });
    }
    if (url.hostname !== "db.test") return new Response("", { status: 404 });
    if (url.pathname.startsWith("/auth/v1/admin/users/")) return Response.json(user);
    if (url.pathname === "/auth/v1/user") return init.headers.Authorization === "Bearer dono" ? Response.json(user) : new Response("", { status: 401 });
    const table = url.pathname.split("/").at(-1);
    if (!init.method || init.method === "GET") return Response.json(tables[table]?.() ?? []);
    if (table === "notification_log" && init.method === "POST") {
      const added = body.filter(({ key }) => !world.log.has(key));
      for (const { key } of added) world.log.add(key);
      return init.headers.Prefer.includes("representation") ? Response.json(added, { status: 201 }) : new Response(null, { status: 201 });
    }
    if (table === "notification_log" && init.method === "DELETE") world.log.delete(url.searchParams.get("key")?.replace(/^eq\./, ""));
    if (table === "news_cache") for (const row of body) world.cache.set(row.ticker, { items: [], fetched_at: null, ...world.cache.get(row.ticker), ...row });
    if (table === "transactions" && init.method === "POST") world.transactions.push(...body.map((row, index) => ({ ...row, id: `t${index}` })));
    if (table === "accounts") Object.assign(world.account, body);
    return new Response(null, { status: 204 });
  }
  const tasks = [];
  const handler = createNotifyHandler({
    SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "servico", MONETA_OWNER_EMAIL: "dono@exemplo.com", MONETA_ACCESS_TOKEN: "x",
  }, http, (value) => tasks.push(value), () => world.time);
  world.run = async (nextTime) => {
    if (nextTime) world.time = Date.parse(nextTime);
    const response = await handler(new Request("https://db.test", { method: "POST", headers: { "x-cron-secret": "segredo" } }));
    assert.equal(response.status, 202);
    await Promise.all(tasks);
    return world.pushes.splice(0);
  };
  world.ask = (token) => handler(new Request("https://db.test", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ action: "today" }) }));
  return world;
}

const night = "2026-12-30T23:07:00Z";
const lunch = { id: "p1", date: "2026-12-30", amount: 4250, direction: "purchase", description: "Almoço" };
const plain = (text) => text.replaceAll("\u00a0", " ");
const askedBank = (world) => world.calls.filter((call) => call.includes("onrender.com")).length;

test("noite: busca no banco antes, conta o gasto novo e não repete", async () => {
  const world = createWorld({ time: night, purchases: [lunch] });
  world.account.bank_synced_at = "2026-12-30T20:00:00Z"; // Há 3 horas: antes, o banco só seria consultado depois de 12.
  const [message, ...others] = await world.run();
  assert.equal(others.length, 0);
  assert.equal(plain(message.title), "Gastos de hoje: R$ 42,50");
  assert.equal(message.page, "Hoje");
  assert.doesNotMatch(message.body, /Banco/);
  assert.equal(askedBank(world), 1);
  assert.deepEqual(await world.run(), []);
  assert.deepEqual(await world.run("2026-12-31T00:07:00Z"), []);
  assert.equal(askedBank(world), 1);
});

test("noite: com o banco fora, envia dizendo de quando são os dados", async () => {
  const [message] = await createWorld({ time: night, bank: "fora" }).run();
  assert.equal(message.title, "Nenhum gasto registrado hoje");
  assert.match(message.body, /Banco sem atualização completa desde 29\/12 às 14:05\./);
});

test("noite: se não chegou em nenhum aparelho, tenta de novo na próxima hora e para às 22h", async () => {
  const world = createWorld({ time: night });
  world.push = 500;
  await world.run();
  assert.equal(world.log.size, 0);
  world.push = 201;
  assert.equal((await world.run("2026-12-31T00:07:00Z")).length, 1);
  const late = createWorld({ time: "2026-12-31T02:07:00Z" });
  assert.deepEqual(await late.run(), []);
});

test("duas execuções ao mesmo tempo enviam um resumo só", async () => {
  const world = createWorld({ time: night });
  assert.equal((await Promise.all([world.run(), world.run()])).flat().length, 1);
});

test("dois aparelhos recebem o mesmo resumo", async () => {
  assert.equal((await createWorld({ time: night, devices: 2 }).run()).length, 2);
});

test("desligado na página Avisos não sai nem acorda o banco", async () => {
  const world = createWorld({ time: night, settings: { digestEvening: false } });
  world.account.bank_synced_at = "2026-12-30T20:00:00Z";
  assert.deepEqual(await world.run(), []);
  assert.equal(askedBank(world), 0);
});

test("manhã: variação e notícia; com as notícias fora, sai sem elas", async () => {
  const morning = "2026-12-30T11:07:00Z";
  const [message] = await createWorld({ time: morning }).run();
  assert.equal(message.title, "Bom dia! Carteira +10,0%");
  assert.match(message.body, /Pregão de 29\/12: AAAA3 \+10,0%\nAAAA3 lucra mais \(Jornal\)/);
  const [noNews] = await createWorld({ time: morning, news: "fora" }).run();
  assert.match(noNews.body, /notícias não responderam/);
});

test("manhã: sem preço nem notícia, espera a próxima hora", async () => {
  const world = createWorld({ time: "2026-12-30T11:07:00Z", news: "fora", quotes: "fora" });
  assert.deepEqual(await world.run(), []);
  world.quotes = "ok";
  assert.equal((await world.run("2026-12-30T12:07:00Z")).length, 1);
});

test("domingo: resumo da semana às 9h, separado do da manhã", async () => {
  const world = createWorld({ time: "2027-01-03T11:07:00Z", purchases: [lunch] });
  assert.equal((await world.run()).length, 1);
  const [message, ...others] = await world.run("2027-01-03T12:07:00Z");
  assert.equal(others.length, 0);
  assert.equal(plain(message.title), "Sua semana: R$ 42,50 em gastos");
});

test("o agendador completa as notícias mesmo sem resumo para enviar", async () => {
  const world = createWorld({ time: "2026-12-30T17:07:00Z" });
  assert.deepEqual(await world.run(), []);
  assert.equal(world.cache.get("AAAA3").items.length, 1);
});

test("a tela Hoje só responde a quem está na conta, mesmo com as notícias fora", async () => {
  const world = createWorld({ time: night, news: "fora" });
  assert.equal((await world.ask("outro")).status, 401);
  const data = await (await world.ask("dono")).json();
  assert.equal(data.quotes[0].ticker, "AAAA3");
  assert.deepEqual(data.news, { items: [], updatedAt: null, isStale: true });
});

test("noite: o servidor também separa os gastos de outras pessoas", async () => {
  const row = (id, type, value, extra) => ({
    id, account_id: "a1", external_id: id, date: "2026-12-30", type, value, category: "Outros", classification: "ordinary", ignored: false, method: null, counterpart: null, ...extra,
  });
  const saved = [
    row("s1", "expense", 300, { description: "Tênis" }), row("s2", "expense", 40, { description: "Mercado" }),
    row("s3", "income", 300, { description: "Pix recebido de Maria", counterpart: "Maria", method: "pix", category: "Pix e transferências" }),
  ];
  const metadata = { sharing: { people: [{ key: "maria", name: "Maria" }] } };
  const [message] = await createWorld({ time: night, saved, metadata }).run();
  assert.equal(plain(message.title), "Gastos de hoje: R$ 40,00");
  assert.match(plain(message.body), /^Mercado R\$ 40,00\nRestam R\$ 960,00 de R\$ 1\.000,00/);
  const [everything] = await createWorld({ time: night, saved }).run();
  assert.equal(plain(everything.title), "Gastos de hoje: R$ 340,00");
});

test("noite: em mês novo valem os limites do mês anterior", async () => {
  const time = "2027-01-05T23:07:00Z";
  assert.match(plain((await createWorld({ time }).run())[0].body), /Restam R\$ 1\.000,00/);
  assert.doesNotMatch((await createWorld({ time, metadata: { budget_month: "2027-01" } }).run())[0].body, /orçamentos/);
});
