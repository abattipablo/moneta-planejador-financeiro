import assert from "node:assert/strict";
import test from "node:test";
import { buildWealthTimeline, summarizePayments } from "../src/lib/portfolioHistory.js";

test("resume apenas pagamentos confirmados até hoje e mantém anúncios separados", () => {
  const summary = summarizePayments([
    { status: "received", paymentDate: "2024-12-01", amount: 60 },
    { status: "received", paymentDate: "2025-04-30", amount: 24 },
    { status: "received", paymentDate: "2025-05-01", amount: 12 },
    { status: "received", paymentDate: "2026-04-01", amount: 24 },
    { status: "received", paymentDate: "2026-04-15", amount: 12 },
    { status: "received", paymentDate: "2026-04-16", amount: 100 },
    { status: "estimated", paymentDate: "2026-04-12", amount: 50 },
    { status: "announced", paymentDate: "2026-04-11", amount: 10 },
    { status: "announced", paymentDate: "2026-06-01", amount: 25 },
  ], "2026-04-15");

  const { months, ...totals } = summary;
  assert.deepEqual(totals, {
    monthTotal: 36,
    yearTotal: 36,
    trailingTotal: 48,
    trailingAverage: 4,
    allTotal: 132,
    announcedTotal: 35,
  });
  assert.equal(months.length, 13);
  assert.deepEqual(months[0], { key: "2025-05", received: 12, announced: 0 });
  assert.deepEqual(months[11], { key: "2026-04", received: 36, announced: 10 });
  assert.deepEqual(months[12], { key: "2026-06", received: 0, announced: 25 });
});

test("separa os fluxos externos da variação entre saldos e mantém apenas datas registradas", () => {
  const snapshots = [
    { date: "2026-03-31", amount: 1349.35 },
    { date: "2026-01-31", amount: 1000.05 },
    { date: "2026-02-28", amount: 1200.15 },
  ];
  const flows = [
    { date: "2026-01-01", type: "deposit", amount: 100 },
    { date: "2026-01-31", type: "deposit", amount: 100 },
    { date: "2026-02-28", type: "deposit", amount: 200.1 },
    { date: "2026-03-31", type: "withdrawal", amount: 50.2 },
    { date: "2026-04-01", type: "deposit", amount: 10 },
  ];

  assert.deepEqual(buildWealthTimeline(snapshots, flows), {
    points: [
      { date: "2026-01-31", amount: 1000.05, netFlows: 0, growth: 0 },
      { date: "2026-02-28", amount: 1200.15, netFlows: 200.1, growth: 0 },
      { date: "2026-03-31", amount: 1349.35, netFlows: 149.9, growth: 199.4 },
    ],
  });
  assert.equal(snapshots[0].date, "2026-03-31");
  assert.deepEqual(buildWealthTimeline([], flows), { points: [] });
});
