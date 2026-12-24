import assert from "node:assert/strict";
import test from "node:test";
import { getAssets, getTreasury, readAssets } from "../supabase/functions/market-data/sources.ts";

const time = (date) => Date.parse(`${date}T13:00:00Z`) / 1000;
const yahoo = {
  chart: { result: [{
    meta: { regularMarketPrice: 40, longName: "Empresa" },
    timestamp: ["2026-08-28", "2026-08-31", "2026-09-01", "2026-09-30"].map(time),
    indicators: { quote: [{ close: [10, 11, 12, 20] }] },
    events: {
      dividends: { a: { date: time("2026-09-01"), amount: 0.5 } },
      splits: { b: { date: time("2026-09-15"), numerator: 2, denominator: 1 } },
    },
  }] },
};

test("Yahoo: data-com é o pregão anterior e o desdobramento é desfeito", async () => {
  const { assets, errors } = await getAssets(async (url) => (
    url.includes("ERRO3") ? new Response("", { status: 404 }) : Response.json(yahoo)
  ), undefined, [{ ticker: "TEST3", type: "Ações" }, { ticker: "ERRO3", type: "Ações" }], "2026-08-01");
  assert.deepEqual(errors, ["ERRO3"]);
  assert.deepEqual(assets[0].months, { "2026-08": 22, "2026-09": 20 });
  assert.deepEqual(assets[0].dividends, [{ comDate: "2026-08-31", exDate: "2026-09-01", payDate: null, amount: 1, kind: "" }]);
});

test("brapi: usa a data de pagamento quando o plano libera e cai no Yahoo quando não", async () => {
  const row = { lastDatePrior: "2026-08-31T03:00:00.000Z", paymentDate: "2026-11-20T03:00:00.000Z", rate: 0.7, label: "JCP" };
  const run = (status) => getAssets(async (url) => (url.includes("brapi")
    ? Response.json({ results: [{ symbol: "TEST3", data: { cashDividends: [row, { ...row, label: "AMORTIZACAO" }] } }] }, { status })
    : Response.json(yahoo)), "token", [{ ticker: "TEST3", type: "Ações" }], "2026-08-01");
  assert.deepEqual((await run(200)).assets[0].dividends, [{ comDate: "2026-08-31", exDate: null, payDate: "2026-11-20", amount: 0.7, kind: "JCP" }]);
  assert.equal((await run(403)).assets[0].dividends[0].payDate, null);
});

test("cripto sem par em real passa pelo dólar digital", async () => {
  const { assets } = await getAssets(async (url) => {
    if (url.includes("symbol=XYZBRL")) return new Response("", { status: 400 });
    return Response.json([[Date.parse("2026-12-01"), "0", "0", "0", url.includes("USDTBRL") ? "5" : "2"]]);
  }, undefined, [{ ticker: "XYZ", type: "Criptomoedas" }], "2026-12-01");
  assert.equal(assets[0].price, 10);
});

test("Tesouro: acha o preço do dia da compra ou do último dia útil e para de ler cedo", async () => {
  const line = (date, buy, sell) => `Tesouro Selic;01/03/2029;${date};0,05;0,06;${buy};${sell};${sell}\n`;
  let sent = 0;
  const body = new ReadableStream({ pull(controller) {
    const parts = ["Tipo Titulo;Data Vencimento;Data Base\n" + line("22/12/2026", "110,50", "110,00"), line("17/08/2026", "101,00", "100,00"),
      line("14/08/2026", "100,00", "99,00"), line("13/08/2026", "1,00", "1,00")];
    if (sent < parts.length) controller.enqueue(new TextEncoder().encode(parts[sent++]));
    else if (sent++ > 50) controller.close();
    else controller.enqueue(new TextEncoder().encode(line("12/08/2026", "1,00", "1,00")));
  } });
  const result = await getTreasury(async () => new Response(body), [{ title: "Tesouro Selic", maturity: "2029-03-01", date: "2026-08-15" }]);
  assert.deepEqual(result.titles, [{ title: "Tesouro Selic", maturity: "2029-03-01", rate: 0.05, price: 110.5 }]);
  assert.deepEqual([result.prices[0].buy, result.prices[0].now], [100, 110]);
  assert.ok(sent < 10);
});

test("recusa códigos que não são de ativos", () => {
  assert.deepEqual(readAssets([{ ticker: "BTC", type: "Criptomoedas" }, { ticker: "BTC", type: "Ações" }, { ticker: "../X", type: "Ações" }, null]),
    [{ ticker: "BTC", type: "Criptomoedas" }]);
});
