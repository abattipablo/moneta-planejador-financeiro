import assert from "node:assert/strict";
import test from "node:test";
import { filterByPeriod, sumOwnExpense } from "../src/lib/finance.js";
import { prepareTransactions } from "../src/lib/ownership.js";
import { getBankSync, getHeldAssets, summarizeDividends, summarizePortfolio, summarizeSpending, summarizeWeek } from "../src/lib/daySummary.js";
import { buildEveningDigest, buildMorningDigest, buildWeeklyDigest, getBrasiliaTime, getDueDigests } from "../src/lib/digests.js";

const today = "2026-12-30";
const plain = (text) => text.replaceAll("\u00a0", " ");
const spend = (description, value, date = today, extra) => ({ id: description, description, value, date, type: "expense", category: "Lazer", ...extra });
const on = { digestMorning: true, digestEvening: true, digestWeekly: true };
const due = (iso, settings = on, sent = []) => getDueDigests({ settings, sent: new Set(sent), time: getBrasiliaTime(new Date(iso)) }).map((item) => item.key);

test("horário e dia seguem Brasília, não o servidor", () => {
  assert.deepEqual(getBrasiliaTime(new Date("2026-12-31T01:07:00Z")), { date: "2026-12-30", hour: 22, weekday: 3 });
  assert.deepEqual(getBrasiliaTime(new Date("2027-01-03T03:00:00Z")), { date: "2027-01-03", hour: 0, weekday: 0 });
});

test("cada resumo sai no seu horário, uma vez, e só se estiver ligado", () => {
  assert.deepEqual(due("2026-12-30T10:07:00Z"), []);
  assert.deepEqual(due("2026-12-30T11:07:00Z"), ["digestMorning"]);
  assert.deepEqual(due("2026-12-30T15:07:00Z"), []);
  assert.deepEqual(due("2026-12-30T23:07:00Z"), ["digestEvening"]);
  assert.deepEqual(due("2026-12-31T01:07:00Z"), ["digestEvening"]);
  assert.deepEqual(due("2027-01-03T12:07:00Z"), ["digestMorning", "digestWeekly"]);
  assert.deepEqual(due("2027-01-04T12:07:00Z"), ["digestMorning"]);
  assert.deepEqual(due("2026-12-30T23:07:00Z", { ...on, digestEvening: false }), []);
  assert.deepEqual(due("2026-12-31T00:07:00Z", on, ["digest:digestEvening:2026-12-30"]), []);
  assert.deepEqual(due("2026-12-31T23:07:00Z", on, ["digest:digestEvening:2026-12-30"]), ["digestEvening"]);
});

test("gastos do dia deixam de fora transferências, receitas e itens desconsiderados", () => {
  const spending = summarizeSpending({
    today, budgets: [{ category: "Lazer", month: "2026-12-01", limitAmount: 200 }, { category: "Saúde", month: "2026-12-01", limitAmount: 50 }, { category: "Lazer", month: "2026-11-01", limitAmount: 9 }],
    transactions: [
      spend("Cinema", 30), spend("Jogo", 80, today, { isPending: true }), spend("Fatura", 900, today, { classification: "bill" }),
      spend("Fora", 10, today, { ignored: true }), spend("Salário", 5000, today, { type: "income" }),
      spend("Show", 100, "2026-12-10"), spend("Futuro", 70, "2026-12-31"), spend("Antigo", 40, "2026-11-30"),
    ],
  });
  assert.deepEqual(spending.items.map((item) => item.description), ["Jogo", "Cinema"]);
  assert.equal(spending.total, 110);
  assert.deepEqual([spending.budget.limit, spending.budget.spent, spending.budget.left], [250, 280, -30]);
  assert.deepEqual(spending.budget.categories.map((item) => [item.category, item.left]), [["Lazer", -80], ["Saúde", 50]]);
});

test("resumo da noite com gastos, sem gastos e com o banco atrasado", () => {
  const budgets = [{ category: "Lazer", month: "2026-12-01", limitAmount: 200 }];
  const evening = (transactions, bank = null, list = budgets) => buildEveningDigest({ bank, spending: summarizeSpending({ transactions, budgets: list, today }) });
  const full = evening([spend("Cinema", 30), spend("Jogo", 80), spend("Café", 5), spend("Bala", 1)]);
  assert.equal(plain(full.title), "Gastos de hoje: R$ 116,00");
  assert.equal(plain(full.body), "Jogo R$ 80,00 · Cinema R$ 30,00 · Café R$ 5,00 e mais 1\nRestam R$ 84,00 de R$ 200,00 nos orçamentos do mês.");
  assert.equal(full.page, "Hoje");
  const none = evening([], null, []);
  assert.deepEqual([none.title, none.body], ["Nenhum gasto registrado hoje", ""]);
  assert.match(evening([], { syncedAt: "2026-12-29T17:05:00Z" }).body, /Banco sem atualização completa desde 29\/12 às 14:05\.$/);
  assert.match(evening([], { syncedAt: null }).body, /ainda não foi atualizado/);
  assert.match(plain(evening([spend("TV", 250)]).body), /passaram em R\$ 50,00/);
});

test("ativos em carteira e variação separam bolsa e cripto", () => {
  const operation = (investmentId, operationType, quantity) => ({ investmentId, operationType, quantity });
  const held = getHeldAssets(
    [["a", "AAAA3", "Ações"], ["b", "BBBB11", "Fundos imobiliários"], ["c", "BTC", "Criptomoedas"], ["d", "DDDD3", "Ações"], ["e", "EEEE3", "Ações"]]
      .map(([id, ticker, type]) => ({ id, ticker, type })),
    [operation("a", "buy", 10), operation("b", "buy", 1), operation("c", "buy", 0.1), operation("d", "buy", 5), operation("d", "sell", 5), operation("e", "buy", 1)],
  );
  assert.deepEqual(held.map((item) => item.ticker), ["AAAA3", "BBBB11", "BTC", "EEEE3"]);
  const day = summarizePortfolio(held, [
    { ticker: "AAAA3", price: 11, previous: 10, weekAgo: 22, date: "2026-12-29" },
    { ticker: "BBBB11", price: 90, previous: 45, weekAgo: 90, date: "2026-12-22" },
    { ticker: "BTC", price: 90, previous: 100, weekAgo: 90, date: today },
  ]);
  assert.equal(day.marketDate, "2026-12-29");
  assert.deepEqual([day.market.value, day.market.change, day.market.percent], [200, 10, 10 / 190 * 100]);
  assert.equal(day.crypto.change, -1);
  assert.equal(day.items.find((item) => item.ticker === "BBBB11").change, 0);
  assert.deepEqual(day.missing, ["EEEE3"]);
  assert.equal(summarizePortfolio(held, [{ ticker: "AAAA3", price: 11, previous: 10, weekAgo: 22, date: today }], "weekAgo").market.percent, -50);
  assert.equal(summarizePortfolio(held, []).market, null);
});

test("resumo da manhã diz de que pregão é o preço e fica calado sem nada para contar", () => {
  const dividends = summarizeDividends([
    { id: 1, assetLabel: "AAAA3", paymentDate: today, amount: 12.5 }, { id: 2, assetLabel: "BBBB11", paymentDate: "2027-01-10", amount: 3 },
    { id: 3, assetLabel: "CCCC3", paymentDate: "2026-12-29", amount: 3 },
  ], today);
  assert.deepEqual([dividends.todayTotal, dividends.upcoming.map((item) => item.id)], [12.5, [2]]);
  const portfolio = summarizePortfolio([{ ticker: "AAAA3", type: "Ações", quantity: 10 }], [{ ticker: "AAAA3", price: 9, previous: 10, weekAgo: 10, date: "2026-12-29" }]);
  const news = { items: [{ title: "AAAA3 sobe", source: "Jornal" }], isStale: false };
  const morning = buildMorningDigest({ today, dividends, news, portfolio });
  assert.equal(morning.title, "Bom dia! Carteira −10,0%");
  assert.equal(plain(morning.body), "Pregão de 29/12: AAAA3 −10,0%\nProventos hoje: AAAA3 R$ 12,50\nAAAA3 sobe (Jornal)");
  const nothing = { today, dividends: summarizeDividends([], today), news: { items: [], isStale: true }, portfolio: summarizePortfolio([], []) };
  assert.equal(buildMorningDigest(nothing), null);
  assert.match(buildMorningDigest({ ...nothing, portfolio }).body, /notícias não responderam/);
});

test("semana compara sete dias completos e lista o que vence", () => {
  const sunday = "2027-01-03";
  const accounts = [{ id: "c", name: "Cartão", type: "Cartão de crédito", bankId: "x", bankSyncedAt: "2027-01-03T12:00:00Z", bankInfo: { bills: [{ due: "2027-01-08", total: 30000, paid: 0 }] } }, { bankId: "y", bankSyncedAt: "2027-01-01T12:00:00Z" }];
  assert.deepEqual(getBankSync(accounts), { isLinked: true, syncedAt: "2027-01-01T12:00:00Z" });
  const week = summarizeWeek({
    today: sunday, accounts: accounts.slice(0, 1),
    fixedIncome: [{ id: 1, name: "CDB", maturityDate: "2027-01-05", currentAmount: 1000 }, { id: 2, name: "Longe", maturityDate: "2027-02-05", currentAmount: 1 }],
    transactions: [spend("Hoje", 500, sunday), spend("Sábado", 60, "2027-01-02"), spend("Domingo", 40, "2026-12-27"), spend("Antes", 150, "2026-12-26"), spend("Velho", 9, "2026-12-19")],
  });
  assert.deepEqual([week.total, week.previous, week.upcoming.map((item) => item.name)], [100, 150, ["CDB", "Fatura Cartão"]]);
  const message = buildWeeklyDigest({ bank: null, week, portfolio: summarizePortfolio([], []) });
  assert.equal(plain(message.title), "Sua semana: R$ 100,00 em gastos");
  assert.equal(plain(message.body), "27/12 a 02/01: R$ 50,00 a menos que na anterior.\nVence em breve: CDB R$ 1.000,00 em 05/01 · Fatura Cartão R$ 300,00 em 08/01");
});

const accounts = [{ id: "c", type: "Cartão de crédito", bankInfo: { pending: [{ id: "pend", date: today, amount: 1500, direction: "purchase", description: "Lanche" }] } }];
const card = (description, value, date = today) => spend(description, value, date, { accountId: "c", externalId: `x${description}`, classification: "ordinary", ignored: false });
const pix = (id, value, date = today) => ({ id, externalId: id, accountId: "b", description: "Pix recebido de Maria", counterpart: "Maria", method: "pix", category: "Pix e transferências", type: "income", classification: "ordinary", value, date });
const sharing = {
  people: [{ key: "maria", name: "Maria" }],
  installments: [{ accountId: "c", name: "geladeira", count: 10, amount: 200, own: 50 }],
};

test("o que é de outra pessoa sai dos gastos de hoje e bate com a Visão Geral", () => {
  const rows = [card("Tênis da Maria", 300), card("Geladeira", 200), card("Mercado", 40), pix("volta", 300), pix("avulso", 20.5)];
  const transactions = prepareTransactions(accounts, rows, sharing);
  const spending = summarizeSpending({ transactions, today, budgets: [{ category: "Lazer", month: "2026-12-01", limitAmount: 500 }] });
  // 50 da geladeira, 40 do mercado e 15 do lanche pendente. O Pix sem compra vai para a parte da geladeira que era dela.
  assert.equal(spending.total, 105);
  assert.equal(spending.total, sumOwnExpense(filterByPeriod(transactions, "days:1", today)));
  assert.equal(spending.items.find((item) => item.description === "Tênis da Maria").ownValue, 0);
  assert.equal(spending.budget.spent, 90);
  const message = buildEveningDigest({ bank: null, spending });
  assert.match(plain(message.body), /^Geladeira R\$ 50,00 · Mercado R\$ 40,00 · Lanche R\$ 15,00\n/);
  assert.doesNotMatch(message.body, /Tênis|Tenis/);
});

test("devolução sem compra identificada desconta do total e aparece no resumo", () => {
  const spending = summarizeSpending({ transactions: prepareTransactions([], [card("Mercado", 40), pix("avulso", 15)], sharing), today, budgets: [] });
  assert.deepEqual([spending.total, spending.paidBack], [25, 15]);
  assert.match(plain(buildEveningDigest({ bank: null, spending }).body), /Já descontados R\$ 15,00 que outras pessoas devolveram\./);
  const onlyHers = summarizeSpending({ transactions: prepareTransactions([], [card("Tênis", 300), pix("volta", 300)], sharing), today, budgets: [] });
  assert.equal(buildEveningDigest({ bank: null, spending: onlyHers }).title, "Nenhum gasto registrado hoje");
});

test("a semana usa a mesma regra", () => {
  const week = summarizeWeek({ accounts: [], today, transactions: prepareTransactions([], [
    card("Tênis", 300, "2026-12-28"), pix("volta", 300, "2026-12-29"), card("Geladeira", 200, "2026-12-27"), card("Mercado", 40, "2026-12-18"),
  ], sharing) });
  assert.deepEqual([week.total, week.previous], [50, 40]);
});

test("sem orçamento no mês, repete o último, a não ser que a pessoa tenha apagado todos", () => {
  const budgets = [{ category: "Lazer", month: "2026-11-01", limitAmount: 80 }];
  const values = { transactions: [spend("Cinema", 30)], budgets, today };
  assert.equal(summarizeSpending(values).budget.left, 50);
  assert.equal(summarizeSpending({ ...values, budgetMonth: "2026-12" }).budget, null);
});

test("a ordem em que os lançamentos chegam não muda o resultado", () => {
  const rows = [card("Tênis", 300, "2026-12-28"), card("Bota", 300, "2026-12-27"), pix("volta", 300), card("Mercado", 40)];
  const total = (list) => sumOwnExpense(prepareTransactions(accounts, list, sharing));
  assert.equal(total(rows), total([...rows].reverse()));
});
