import assert from "node:assert/strict";
import test from "node:test";
import { buildPortfolioReturns } from "../src/lib/portfolioReturns.js";

test("distingue perda integral observada de retorno sem base após saldo zerado", () => {
  const snapshots = [{ date: "2026-01-31", amount: 100 }, { date: "2026-02-28", amount: 0 }];
  assert.equal(buildPortfolioReturns(snapshots, [], "2026-03-01").month, -1);
  const restarted = buildPortfolioReturns([...snapshots, { date: "2026-03-31", amount: 50 }, { date: "2026-04-30", amount: 55 }], [{ date: "2026-03-31", type: "deposit", amount: 50 }], "2026-05-01");
  assert.equal(restarted.cumulative, null);
  assert.ok(Math.abs(restarted.month - 0.1) < 1e-12);
});

test("exibe retorno nas datas registradas mesmo sem fechamento de mês", () => {
  const snapshots = [{ date: "2026-02-05", amount: 100 }, { date: "2026-02-15", amount: 110 }];
  const returns = buildPortfolioReturns(snapshots, [], "2026-02-16");
  assert.equal(returns.month, null);
  assert.equal(returns.datedReturns.length, 1);
  assert.equal(returns.datedReturns[0].date, "2026-02-15");
  assert.ok(Math.abs(returns.datedReturns[0].cumulative - 0.10) < 1e-12);
});

test("aporte e retirada sem ganho não aumentam o retorno", () => {
  const snapshots = [{ date: "2025-12-31", amount: 100 }, { date: "2026-01-10", amount: 150 }, { date: "2026-01-31", amount: 120 }];
  const flows = [{ date: "2026-01-10", type: "deposit", amount: 50 }, { date: "2026-01-31", type: "withdrawal", amount: 30 }];
  const returns = buildPortfolioReturns(snapshots, flows, "2026-02-01");
  assert.equal(returns.month, 0);
  assert.equal(returns.year, 0);
  assert.equal(returns.trailing, null);
});

test("encadeia ganhos e ignora o fluxo já incluído no saldo inicial", () => {
  const snapshots = [{ date: "2026-01-31", amount: 100 }, { date: "2026-02-15", amount: 160 }, { date: "2026-02-28", amount: 176 }];
  const flows = [{ date: "2026-01-31", type: "deposit", amount: 100 }, { date: "2026-02-15", type: "deposit", amount: 50 }];
  const returns = buildPortfolioReturns(snapshots, flows, "2026-03-01");
  assert.ok(Math.abs(returns.month - 0.21) < 1e-12);
  assert.ok(Math.abs(returns.cumulative - 0.21) < 1e-12);
});

test("não inventa retorno em lacunas e permite períodos válidos posteriores", () => {
  const snapshots = [{ date: "2025-12-31", amount: 100 }, { date: "2026-01-31", amount: 120 }, { date: "2026-02-28", amount: 126 }];
  const flows = [{ date: "2026-01-15", type: "deposit", amount: 20 }];
  const returns = buildPortfolioReturns(snapshots, flows, "2026-03-01");
  assert.deepEqual(returns.missingDates, ["2026-01-15"]);
  assert.equal(returns.cumulative, null);
  assert.equal(returns.year, null);
  assert.ok(Math.abs(returns.month - 0.05) < 1e-12);
});
