import assert from "node:assert/strict";
import test from "node:test";
import {
  adjustForSplits, compoundSince, discountProfits, getAveragePayout, getExpectedBalance, getExpectedGrowth, getGordonPrice, getGrowthPath,
  getNetRate, getTerminalGrowth, getYearlyPayouts, listReferences, shiftYear, summarizeIncome,
} from "../src/lib/valuation.js";
import { getFundamentals } from "../supabase/functions/market-data/sources.ts";

const near = (actual, expected, margin = 0.01) => assert.ok(Math.abs(actual - expected) <= margin, `${actual} ≠ ${expected}`);

test("fluxo de caixa confere com um caso conhecido", () => {
  assert.equal(getExpectedGrowth(19.3, 66.88), 6.39);
  const growths = getGrowthPath(6.39, 5);
  assert.deepEqual(growths, [6.39, 6, 5.5, 5, 4.5]);
  assert.equal(getTerminalGrowth(growths), 4.5);
  const { rows, total, projected, terminal, price } = discountProfits({ lastYear: 2025, lastProfit: 16550e6, growths, discount: 13.5, terminalGrowth: 4.5, shares: 1e10 });
  near(rows[0].profit, 17607545000, 1);
  assert.deepEqual(rows.slice(0, 4).map((row) => Math.round(row.present / 1e6)), [15513, 14488, 13467, 12458]);
  assert.equal(rows[4].year, 2030);
  near(projected + terminal, total);
  near(price, total / 1e10);
  // Com crescimento constante, a conta em etapas é igual à perpetuidade direta.
  near(discountProfits({ lastYear: 1, lastProfit: 100, growths: [3, 3, 3], discount: 13, terminalGrowth: 3, shares: 1 }).price, 1030);
});

test("crescimento converge para o longo prazo sem passar dele", () => {
  assert.deepEqual(getGrowthPath(20, 5), [20, 16.13, 12.25, 8.38, 4.5]);
  assert.deepEqual(getGrowthPath(2, 3), [2, 2, 2]);
  assert.deepEqual(getGrowthPath(-3, 3), [-3, -3, -3]);
  assert.deepEqual([getTerminalGrowth([-3]), getTerminalGrowth([12]), getExpectedGrowth(20, 130), getExpectedGrowth(200, 0)], [0, 4.5, 0, 25]);
});

test("payout usa proventos ajustados por desdobramento", () => {
  const dividends = adjustForSplits([{ comDate: "2024-05-10", amount: 2 }, { comDate: "2025-05-10", amount: 1 }], [{ date: "2025-01-10", factor: 2 }]);
  assert.deepEqual(dividends.map((item) => item.amount), [1, 1]);
  const years = [{ year: 2024, profit: 200, shares: 100 }, { year: 2025, profit: 300, shares: 100 }];
  assert.equal(getAveragePayout(years, dividends), 41.66);
  // Um ano com pagamento extraordinário conta no máximo 100%, e ano com prejuízo fica de fora.
  const unusual = [{ year: 2023, profit: -10, shares: 100 }, { year: 2024, profit: 50, shares: 100 }, { year: 2025, profit: 200, shares: 100 }];
  assert.deepEqual(getYearlyPayouts(unusual, dividends).map((item) => item.payout), [null, 200, 50]);
  assert.equal(getAveragePayout(unusual, dividends), 75);
  assert.equal(getAveragePayout([{ year: 2025, profit: 300, shares: null }], dividends), null);
  assert.equal(getAveragePayout([{ year: 2025, profit: -5, shares: 1 }], dividends), null);
});

test("preço justo de FII pelo modelo de Gordon", () => {
  const { net, tax } = getNetRate({ rate: 7.37, isReal: true, inflation: 4.82, years: 5.64 });
  assert.equal(tax, 15);
  near(net, 5.94);
  near(getGordonPrice(11.16, 7.94, 0), 140.55);
  near(getGordonPrice(12, 10, 2), 153);
  assert.equal(getGordonPrice(12, 4, 4), null);
  near(getNetRate({ rate: 10, isReal: false, inflation: 0, years: 1 }).net, 8.25);
});

test("rendimentos do fundo, taxas acumuladas e títulos de comparação", () => {
  const today = "2026-12-24";
  const dividends = [["2025-12-24", 9], ["2026-01-30", 1], ["2026-02-27", 1.2], ["2026-02-10", 0.1], ["2026-03-31", 0.8], ["2026-12-30", 5]].map(([comDate, amount]) => ({ comDate, amount }));
  assert.deepEqual(summarizeIncome(dividends, today), { median: 1, last: 0.8, total: 3.1, count: 3 });
  assert.equal(summarizeIncome([], today), null);
  near(compoundSince([["2026-01-01", 50], ["2026-02-01", 1], ["2026-03-01", 1]], "2026-01-01"), 2.01, 0.0001);
  assert.equal(compoundSince(undefined, today), null);
  const titles = [["Tesouro Prefixado", "2032-01-01", 13.9], ["Tesouro IPCA+", "2032-08-15", 7.4], ["Tesouro IPCA+", "2027-08-15", 7], ["Tesouro IPCA+ com Juros Semestrais", "2040-08-15", 7]].map(([title, maturity, rate]) => ({ title, maturity, rate }));
  assert.deepEqual(listReferences(titles, today).map((item) => [item.name, item.isReal]), [["Tesouro IPCA+ 2032", true], ["Tesouro Prefixado 2032", false]]);
  assert.equal(shiftYear("2028-02-29", -1), "2027-02-28");
});

test("lucros em dólar viram reais e units juntam as ações", async () => {
  const row = (asOfDate, raw, currencyCode = "USD") => ({ asOfDate, currencyCode, reportedValue: { raw } });
  const series = {
    annualNetIncome: [row("2025-12-31", 200), null, row("2024-12-31", 100)], annualOrdinarySharesNumber: [row("2025-12-31", 30)],
    trailingNetIncome: [row("2026-09-30", 220)], quarterlyStockholdersEquity: [row("2026-09-30", 1000)], quarterlyOrdinarySharesNumber: [row("2026-09-30", 60)],
  };
  const http = async (url) => url.includes("fundamentus") ? new Response("", { status: 503 }) : Response.json(url.includes("USDBRL=X") ? { chart: { result: [{ meta: { regularMarketPrice: 5 } }] } }
    : { timeseries: { result: Object.entries(series).map(([type, rows]) => ({ meta: { type: [type] }, [type]: rows })) } });
  const company = await getFundamentals(http, "TAEE11");
  assert.deepEqual(company.years, [{ year: 2024, profit: 500, shares: null }, { year: 2025, profit: 1000, shares: 10 }]);
  assert.deepEqual([company.shares, company.equity, company.trailingProfit, company.treasuryShares, company.unit], [20, 5000, 1100, null, 3]);
  assert.deepEqual([(await getFundamentals(http, "XXXX11")).shares, (await getFundamentals(http, "PETR4")).shares], [null, 60]);
  await assert.rejects(getFundamentals(async () => Response.json({ timeseries: { result: [] } }), "NADA3"), /lucros/);
});

test("trimestre que o Yahoo não tem vem do Fundamentus", async () => {
  const row = (asOfDate, raw, currencyCode) => ({ asOfDate, currencyCode, reportedValue: { raw } });
  const page = (date, profit) => new Response(Uint8Array.from(`<td><span>?</span><span>Últ balanço processado</span></td><td>${date}</td><td>Patrim. Líq</td><td>2.000</td><td>Lucro Líquido</td><td>${profit}</td><td>Lucro Líquido</td><td>-30</td>`, (letter) => letter.charCodeAt(0)));
  const run = (html, currency = "BRL", quarters = [row("2025-09-30", 50, currency)]) => getFundamentals(async (url) => {
    if (url.includes("fundamentus")) return html;
    if (url.includes("BRL=X")) return Response.json({ chart: { result: [{ meta: { regularMarketPrice: 5 } }] } });
    const series = {
      annualNetIncome: [row("2025-12-31", 300, currency)], trailingNetIncome: [row("2026-06-30", 320, currency)],
      quarterlyNetIncome: quarters, quarterlyStockholdersEquity: [row("2026-06-30", 1900, currency)],
    };
    return Response.json({ timeseries: { result: Object.entries(series).map(([type, rows]) => ({ meta: { type: [type] }, [type]: rows })) } });
  }, "TEST4").then((item) => [item.trailingProfit, item.equity, item.equityDate, item.source.includes("Fundamentus")]);
  assert.deepEqual(await run(page("30/09/2026", "999")), [240, 2000, "2026-09-30", true]);
  assert.deepEqual(await run(page("30/09/2026", "999"), "BRL", []), [999, 2000, "2026-09-30", true]);
  assert.deepEqual(await run(page("30/06/2026", "999")), [320, 1900, "2026-06-30", false]);
  assert.deepEqual(await run(page("30/06/2026", "1.200"), "USD"), [1200, 2000, "2026-06-30", true]);
  assert.deepEqual(await run(new Response("bloqueado")), [320, 1900, "2026-06-30", false]);
});

test("sabe qual balanço já deveria ter saído", () => {
  assert.deepEqual(["2026-12-24", "2026-11-15", "2026-06-01", "2026-04-10", "2026-02-01"].map(getExpectedBalance), ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30"]);
});
