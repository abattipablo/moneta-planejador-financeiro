import { findAlerts, groupAlerts, readAlertSettings } from "../../../src/lib/alerts.js";
import { prepareTransactions } from "../../../src/lib/ownership.js";
import { getOpeningBalance, planBankImport, readBankFeed } from "../../../src/lib/bankImport.js";
import { getBankSync, getHeldAssets, summarizeDividends, summarizePortfolio, summarizeSpending, summarizeWeek } from "../../../src/lib/daySummary.js";
import { buildEveningDigest, buildMorningDigest, buildWeeklyDigest, digestKey, getBrasiliaTime, getDueDigests } from "../../../src/lib/digests.js";
import { buildDividends } from "../../../src/lib/dividendForecast.js";
import { readPriceTargets } from "../../../src/lib/priceTargets.js";
import { buildWidget } from "../../../src/lib/widget.js";
import { adjustForSplits } from "../../../src/lib/valuation.js";
import { addUpcomingPayouts, getAssets, getQuotes, readAssets } from "../market-data/sources.ts";
import { getNews, type NewsRow } from "./news.ts";
import { createVapidKeys, sendPush, type Subscription, type VapidKeys } from "./push.ts";
import { createWidgetAccess } from "./widgetAccess.ts";

type Env = Record<string, string | undefined>;
type Http = (input: string, init?: RequestInit) => Promise<Response>;
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
type User = { id: string; email?: string; email_confirmed_at?: string | null; user_metadata?: Row };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const syncAge = 12 * 60 * 60 * 1000;
const widgetSyncAge = 3 * 60 * 60 * 1000;
const batchSize = 10;
// Limite de ativos por consulta de notícias e variação, para caber no tempo da função.
const maxAssets = 60;

export function createNotifyHandler(
  env: Env, http: Http = fetch, runLater: (task: Promise<unknown>) => void = () => {}, clock: () => number = Date.now,
) {
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY ?? JSON.parse(env.SUPABASE_SECRET_KEYS ?? "{}").default ?? "";
  const serviceHeaders: Record<string, string> = {
    apikey: serviceKey, "Content-Type": "application/json",
    ...(serviceKey.startsWith("eyJ") ? { Authorization: `Bearer ${serviceKey}` } : {}),
  };

  async function request(path: string, init: RequestInit = {}, prefer = "return=minimal") {
    const response = await http(`${env.SUPABASE_URL}${path}`, {
      ...init, headers: { ...serviceHeaders, Prefer: prefer }, signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`${path.split("?")[0]}: HTTP ${response.status}`);
    return response;
  }
  const read = async (query: string): Promise<Row[]> => await (await request(`/rest/v1/${query}`)).json();
  const write = (method: string, query: string, body?: unknown, prefer?: string) =>
    request(`/rest/v1/${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }, prefer);

  const widgetAccess = createWidgetAccess(read, write, clock);

  /** Lê uma tabela inteira de uma pessoa, em páginas. */
  async function readAll(table: string, userId: string, columns: string) {
    const rows: Row[] = [];
    for (;;) {
      const page = await read(`${table}?select=${columns}&user_id=eq.${userId}&order=id&limit=1000&offset=${rows.length}`);
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  }

  /** As chaves de envio nascem aqui na primeira vez e nunca saem do banco de dados. */
  async function getConfig(): Promise<{ cron_secret: string; vapid: VapidKeys }> {
    const load = async () => (await read("notification_config?select=cron_secret,vapid,function_url&limit=1"))[0];
    let config = await load();
    if (!config) throw new Error("Falta a configuração dos avisos.");
    if (!config.vapid) {
      await write("PATCH", "notification_config?vapid=is.null", { vapid: await createVapidKeys() });
      config = await load();
    }
    const url = `${env.SUPABASE_URL}/functions/v1/notify`;
    if (config.function_url !== url) await write("PATCH", "notification_config?id=is.true", { function_url: url });
    return config as { cron_secret: string; vapid: VapidKeys };
  }

  async function deliver(userId: string, devices: Subscription[], vapid: VapidKeys, message: unknown) {
    const results = await Promise.all(devices.map(async (device) => {
      const result = await sendPush(http, device, vapid, message);
      if (result === "gone") {
        await write("DELETE", `push_subscriptions?user_id=eq.${userId}&endpoint=eq.${encodeURIComponent(device.endpoint)}`)
          .catch((error) => console.error("notify:", error.message));
      }
      return result;
    }));
    return results.filter((result) => result === "sent").length;
  }

  const readAccounts = async (userId: string) => (await readAll("accounts", userId, "id,name,type,opening_balance,bank_id,bank_info,bank_synced_at"))
    .map((row) => ({
      id: row.id, name: row.name, type: row.type, openingBalance: Number(row.opening_balance ?? 0),
      bankId: row.bank_id, bankInfo: row.bank_info, bankSyncedAt: row.bank_synced_at,
    }));
  const readTransactions = async (userId: string) => (await readAll("transactions", userId, "id,account_id,description,category,value,type,date,external_id,classification,ignored,method,counterpart"))
    .map((row) => ({ ...row, accountId: row.account_id, externalId: row.external_id, value: Number(row.value) }));

  async function getMarket(assets: { ticker: string; type: string }[], startDate: string, payouts: boolean, today: string) {
    const found: Row[] = [];
    for (let index = 0; index < assets.length; index += batchSize) {
      const batch = readAssets(assets.slice(index, index + batchSize));
      if (batch.length === 0) continue;
      const result = await getAssets(http, undefined, batch, startDate);
      if (payouts) await addUpcomingPayouts(http, result.assets, batch, today);
      found.push(...result.assets);
    }
    return found;
  }

  /** Os dados de uma pessoa, lidos só quando alguém pede e uma vez por execução. */
  function createLoaders(user: User, today: string) {
    const once = <T>(load: () => Promise<T>) => {
      let result: Promise<T> | undefined;
      return () => result ??= load();
    };
    const investments = once(() => readAll("investments", user.id, "id,ticker,type"));
    const operations = once(async () => (await readAll("investment_operations", user.id, "id,investment_id,operation_type,quantity,operation_date"))
      .map((row) => ({
        investmentId: row.investment_id, operationType: row.operation_type, quantity: Number(row.quantity), operationDate: row.operation_date,
      })));
    const accounts = once(() => readAccounts(user.id));
    return {
      investments, operations, accounts,
      held: once(async () => getHeldAssets(await investments(), await operations()).slice(0, maxAssets)),
      transactions: once(async () => prepareTransactions(await accounts(), await readTransactions(user.id), user.user_metadata?.sharing)),
      budgets: once(async () => (await readAll("budgets", user.id, "id,category,month,limit_amount"))
        .map((row) => ({ category: row.category, month: row.month, limitAmount: Number(row.limit_amount) }))),
      dividends: once(async () => {
        const [paying, payments] = await Promise.all([
          getMarket((await investments()).map(({ ticker, type }) => ({ ticker, type })),
            new Date(Date.parse(today) - 400 * 86400000).toISOString().slice(0, 10), true, today),
          readAll("portfolio_income_payments", user.id, "id,asset_label,status,payment_date,amount"),
        ]);
        return {
          hasMarket: paying.length > 0,
          items: buildDividends({
            investments: await investments(), operations: await operations(), today,
            assets: Object.fromEntries(paying.map((item) => [item.ticker, { ...item, dividends: adjustForSplits(item.dividends, item.splits) }])),
            payments: payments.map((row) => ({
              id: row.id, assetLabel: row.asset_label, status: row.status, paymentDate: row.payment_date, amount: Number(row.amount),
            })),
          }),
        };
      }),
    };
  }
  type Loaders = ReturnType<typeof createLoaders>;

  /** Tudo o que já foi avisado, em páginas: um registro que faltasse aqui viraria aviso repetido. */
  async function readSent(userId: string) {
    const keys = new Set<string>();
    for (let offset = 0; ; offset += 1000) {
      const page = await read(`notification_log?select=key&user_id=eq.${userId}&order=key&limit=1000&offset=${offset}`);
      for (const row of page) keys.add(row.key);
      if (page.length < 1000) return keys;
    }
  }

  async function loadQuotes(assets: { ticker: string; type: string }[]) {
    const found = [];
    for (let index = 0; index < assets.length; index += batchSize) found.push(...await getQuotes(http, readAssets(assets.slice(index, index + batchSize))));
    return found;
  }

  const loadNews = (assets: { ticker: string; type: string }[], wait?: number) => getNews(http, {
    load: async (tickers) => await read(`news_cache?select=ticker,items,fetched_at,tried_at&ticker=in.(${tickers.join(",")})`) as NewsRow[],
    save: (rows) => write("POST", "news_cache?on_conflict=ticker", rows, "resolution=merge-duplicates,return=minimal"),
  }, assets.filter((item) => readAssets([item]).length > 0), { now: clock(), wait });

  /** Uma parte que falha não impede o resto do resumo. */
  async function attempt<T>(task: Promise<T>, fallback: T) {
    try {
      return await task;
    } catch (error) {
      console.error("notify:", error instanceof Error ? error.message : error);
      return fallback;
    }
  }

  async function buildDigest(key: string, user: User, data: Loaders, today: string, syncFailed: boolean, isLastTry: boolean) {
    if (key === "digestMorning") {
      const held = await data.held();
      const [quotes, news, dividends] = await Promise.all([
        attempt(loadQuotes(held), []),
        attempt(loadNews(held), { items: [], updatedAt: null, isStale: true }),
        attempt(data.dividends().then((result) => result.items), []),
      ]);
      // Sem preço nem notícia, vale esperar a próxima hora. Na última, sai com o que houver.
      if (held.length > 0 && quotes.length === 0 && news.items.length === 0 && !isLastTry) return null;
      return buildMorningDigest({ today, news, portfolio: summarizePortfolio(held, quotes), dividends: summarizeDividends(dividends, today) });
    }

    const [accounts, transactions] = await Promise.all([data.accounts(), data.transactions()]);
    const { isLinked, syncedAt } = getBankSync(accounts);
    const isBehind = isLinked && (syncFailed || !(clock() - Date.parse(syncedAt ?? "") < 4 * 3600_000));
    const bank = isBehind ? { syncedAt } : null;
    if (key === "digestEvening") {
      return buildEveningDigest({ bank, spending: summarizeSpending({
        transactions, budgets: await data.budgets(), budgetMonth: user.user_metadata?.budget_month ?? null, today,
      }) });
    }
    const held = await data.held();
    const [quotes, bonds] = await Promise.all([
      attempt(loadQuotes(held), []),
      attempt(readAll("fixed_income_investments", user.id, "id,name,maturity_date,current_amount,amount_invested"), []),
    ]);
    const fixedIncome = bonds.map((row) => ({
      id: row.id, name: row.name, maturityDate: row.maturity_date, amountInvested: Number(row.amount_invested),
      currentAmount: row.current_amount === null ? null : Number(row.current_amount),
    }));
    return buildWeeklyDigest({ bank, portfolio: summarizePortfolio(held, quotes, "weekAgo"), week: summarizeWeek({ accounts, transactions, fixedIncome, today }) });
  }

  async function sendDigest(user: User, devices: Subscription[], vapid: VapidKeys, key: string, message: Row) {
    // Reserva a vez antes de enviar: se duas execuções se cruzarem, só uma consegue gravar a chave.
    const claimed = await (await write("POST", "notification_log?on_conflict=user_id,key",
      [{ user_id: user.id, key }], "resolution=ignore-duplicates,return=representation")).json();
    if (claimed.length === 0) return;
    if (await deliver(user.id, devices, vapid, { ...message, tag: key }) > 0) return;
    // Não chegou em nenhum aparelho: libera para a próxima hora.
    await write("DELETE", `notification_log?user_id=eq.${user.id}&key=eq.${encodeURIComponent(key)}`);
  }

  async function notifyUser(user: User, devices: Subscription[], vapid: VapidKeys, today: string, data: Loaders, sent: Set<string>) {
    const settings = readAlertSettings(user.user_metadata?.notifications);
    const targets = settings.targets ? readPriceTargets(user.user_metadata) : {};
    const [investments, operations] = await Promise.all([data.investments(), data.operations()]);
    const typeOf = new Map(investments.map((item) => [item.ticker, item.type]));

    // Os proventos mudam pouco: uma consulta por dia basta. O preço é conferido a cada execução.
    const dailyKey = `daily:${today}`;
    const wantsDividends = settings.dividends && !sent.has(dailyKey) && operations.length > 0;
    const weekAgo = new Date(Date.parse(today) - 7 * 86400000).toISOString().slice(0, 10);
    const [priced, dividends, accounts, budgets, transactions] = await Promise.all([
      getMarket(Object.keys(targets).map((ticker) => ({ ticker, type: typeOf.get(ticker) ?? "Ações" })), weekAgo, false, today),
      wantsDividends ? data.dividends() : { hasMarket: false, items: [] },
      settings.bills ? data.accounts() : [],
      settings.budgets ? data.budgets() : [],
      settings.budgets ? data.transactions() : [],
    ]);
    const { alerts, rearmed } = findAlerts({
      today, targets, dividends: dividends.items, accounts, transactions, budgets,
      prices: Object.fromEntries(priced.map((item) => [item.ticker, item.price])),
      budgetMonth: user.user_metadata?.budget_month ?? null,
    });

    const remember = (keys: string[]) => write("POST", "notification_log?on_conflict=user_id,key",
      keys.map((key) => ({ user_id: user.id, key })), "resolution=ignore-duplicates,return=minimal");
    let delivered = 0;
    for (const { keys, ...message } of groupAlerts(alerts.filter((item: { key: string }) => !sent.has(item.key)))) {
      // Só marca como avisado o que chegou em algum aparelho. O resto tenta de novo na próxima vez.
      if (await deliver(user.id, devices, vapid, message) === 0) continue;
      delivered += 1;
      await remember(keys);
    }
    if (dividends.hasMarket) await remember([dailyKey]);
    for (const key of rearmed.filter((item: string) => sent.has(item))) {
      await write("DELETE", `notification_log?user_id=eq.${user.id}&key=eq.${encodeURIComponent(key)}`);
    }
    return delivered;
  }

  /** Traz os gastos novos do banco se a última consulta passou de `maxAge`, com as mesmas regras do app. Só para o dono da conexão. */
  async function syncBank(user: User, today: string, maxAge = syncAge) {
    const owner = env.MONETA_OWNER_EMAIL?.trim().toLowerCase();
    const token = env.MONETA_ACCESS_TOKEN?.trim();
    if (!owner || !token || !user.email_confirmed_at || user.email?.toLowerCase() !== owner) return;
    const accounts = await readAccounts(user.id);
    const linked = accounts.filter((account) => account.bankId);
    if (linked.length === 0 || !linked.some((account) => !(clock() - Date.parse(account.bankSyncedAt) < maxAge))) return;

    const apiUrl = (env.MONETA_API_URL?.trim() || "https://moneta-pocket-api.onrender.com").replace(/\/+$/, "");
    if (!apiUrl.startsWith("https://")) return;
    const response = await http(`${apiUrl}/v1/bank-feed`, {
      headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(80_000),
    });
    if (!response.ok) throw new Error(`bank-feed: HTTP ${response.status}`);
    const sources = readBankFeed(await response.json());
    const { inserts, matches } = planBankImport(sources, accounts, await readTransactions(user.id));
    if (inserts.length > 0) {
      await write("POST", "transactions?on_conflict=user_id,external_id", inserts.map((row: Row) => ({ ...row, user_id: user.id })),
        "resolution=ignore-duplicates,return=minimal");
    }
    for (const match of matches) await write("PATCH", `transactions?id=eq.${match.id}&user_id=eq.${user.id}`, match.values);
    const transactions = await readTransactions(user.id);
    for (const source of sources) {
      const account = linked.find((item) => item.bankId === source.id);
      if (!account) continue;
      await write("PATCH", `accounts?id=eq.${account.id}&user_id=eq.${user.id}`, {
        bank_info: source.info, bank_synced_at: new Date(clock()).toISOString(),
        ...(source.balance === null ? {} : { opening_balance: getOpeningBalance(account, source.balance, transactions, today) }),
      });
    }
  }

  const getDevices = async (filter = "") => await read(`push_subscriptions?select=user_id,endpoint,p256dh,auth${filter}`) as (Subscription & { user_id: string })[];

  async function runUser(user: User, devices: Subscription[], vapid: VapidKeys) {
    const time = getBrasiliaTime(new Date(clock()));
    const sent = await readSent(user.id);
    const digests = getDueDigests({ settings: readAlertSettings(user.user_metadata?.notifications), sent, time });
    // Quem fala de gastos busca no banco antes. Se ele falhar, o resumo sai dizendo de quando são os dados.
    const ages = digests.flatMap((digest) => digest.syncAge ? [digest.syncAge * 60_000] : []);
    let syncFailed = false;
    if (ages.length > 0) {
      await syncBank(user, time.date, Math.min(...ages)).catch((error) => {
        syncFailed = true;
        console.error("notify:", error.message);
      });
    }
    const data = createLoaders(user, time.date);
    for (const digest of digests) {
      const message = await attempt(buildDigest(digest.key, user, data, time.date, syncFailed, digest.isLastTry), null);
      if (message) await attempt(sendDigest(user, devices, vapid, digestKey(digest.key, time.date), message), undefined);
    }
    // Depois das 20h o agendador só volta para tentar de novo o resumo da noite.
    if (time.hour > 20) return;
    await notifyUser(user, devices, vapid, time.date, data, sent);
    // Completa aos poucos as notícias que o Google recusou. Aqui ninguém está esperando, então as pausas são maiores.
    await attempt(data.held().then((held) => loadNews(held, 6000)), null);
    // O banco vem por último porque pode demorar. O que ele trouxer entra nos avisos da próxima hora.
    if (ages.length === 0) await syncBank(user, time.date);
  }

  async function readWidget(userId: string) {
    const user: User = await (await request(`/auth/v1/admin/users/${userId}`)).json();
    const { date: today } = getBrasiliaTime(new Date(clock()));
    const data = createLoaders(user, today);
    const held = await data.held();
    const [accounts, transactions, budgets, quotes, news, dividends] = await Promise.all([
      data.accounts(), data.transactions(), data.budgets(), attempt(loadQuotes(held), []),
      attempt(loadNews(held), { items: [], updatedAt: null, isStale: true }),
      attempt(data.dividends().then((result) => result.items), []),
    ]);
    // O banco pode levar mais de um minuto: o widget mostra o que há, e o gasto novo entra na próxima atualização.
    runLater(syncBank(user, today, widgetSyncAge).catch((error) => console.error("notify:", error.message)));
    const spendingData = { transactions, budgets, budgetMonth: user.user_metadata?.budget_month ?? null, today };
    return buildWidget({
      today, news, bank: getBankSync(accounts), portfolio: summarizePortfolio(held, quotes), dividends: summarizeDividends(dividends, today),
      spending: summarizeSpending(spendingData), week: summarizeSpending({ ...spendingData, days: 7 }),
    });
  }

  async function runAll(vapid: VapidKeys) {
    const devices = await getDevices();
    for (const userId of new Set(devices.map((item) => item.user_id))) {
      try {
        const user: User = await (await request(`/auth/v1/admin/users/${userId}`)).json();
        await runUser(user, devices.filter((item) => item.user_id === userId), vapid);
      } catch (error) {
        console.error("notify:", error instanceof Error ? error.message : error);
      }
    }
    const limit = new Date(clock() - 120 * 86400000).toISOString();
    await write("DELETE", `notification_log?sent_at=lt.${limit}&key=not.like.target:*`);
  }

  return async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
    try {
      const secret = req.headers.get("x-cron-secret");
      if (secret) {
        const config = await getConfig();
        if (secret !== config.cron_secret) return json({ error: "Acesso negado." }, 401);
        // O agendador não espera: responde já e termina o trabalho em seguida.
        const task = runAll(config.vapid).catch((error) => console.error("notify:", error.message));
        runLater(task);
        return json({ ok: true }, 202);
      }

      const body = await req.json().catch(() => null);
      const widgetToken = req.headers.get("x-widget-token");
      if (widgetToken) {
        const userId = await widgetAccess.findUser(widgetToken);
        if (!userId) return json({ error: "Conecte o widget de novo pelo Moneta." }, 401);
        if (body?.action !== "widgetOff") return json(await readWidget(userId));
        await widgetAccess.disconnect(widgetToken);
        return json({ ok: true });
      }
      if (body?.action === "widgetConnect") {
        const token = await widgetAccess.connect(body.code);
        return token ? json({ token }) : json({ error: "Este código venceu ou já foi usado. Gere outro no Moneta, em Avisos." }, 400);
      }

      const response = await http(`${env.SUPABASE_URL}/auth/v1/user`, {
        headers: { Authorization: req.headers.get("Authorization") ?? "", apikey: env.SUPABASE_ANON_KEY ?? serviceKey },
        signal: AbortSignal.timeout(10_000),
      });
      const user: User | null = response.ok ? await response.json() : null;
      if (!user?.id) return json({ error: "Entre na sua conta para usar os avisos." }, 401);
      if (body?.action === "widgetStatus") return json({ devices: await widgetAccess.countDevices(user.id) });
      if (body?.action === "widgetCode") {
        const code = await widgetAccess.createCode(user.id);
        return code ? json({ code }) : json({ error: "Você já conectou 5 celulares. Desconecte antes de ligar outro." }, 409);
      }
      if (body?.action === "widgetOff") {
        await widgetAccess.disconnectAll(user.id);
        return json({ devices: 0 });
      }
      if (body?.action === "today") {
        const held = await createLoaders(user, getBrasiliaTime(new Date(clock())).date).held();
        const [quotes, news] = await Promise.all([
          attempt(loadQuotes(held), []), attempt(loadNews(held), { items: [], updatedAt: null, isStale: true }),
        ]);
        return json({ quotes, news });
      }
      const { vapid } = await getConfig();
      if (body?.action === "key") return json({ publicKey: vapid.publicKey });
      if (body?.action === "test") {
        const endpoint = typeof body.endpoint === "string" ? `&endpoint=eq.${encodeURIComponent(body.endpoint)}` : "";
        const devices = await getDevices(`&user_id=eq.${user.id}${endpoint}`);
        const count = await deliver(user.id, devices, vapid, {
          title: "Avisos do Moneta ligados", body: "É assim que os avisos vão chegar.", page: "Avisos", tag: "test",
        });
        return count > 0 ? json({ sent: count }) : json({ error: "O aviso não saiu. Desligue e ligue os avisos neste aparelho." }, 502);
      }
      return json({ error: "Ação inválida." }, 400);
    } catch (error) {
      console.error("notify:", error instanceof Error ? error.message : error);
      return json({ error: "Os avisos não responderam agora. Tente de novo em alguns minutos." }, 500);
    }
  };
}
