import assert from "node:assert/strict";
import test from "node:test";
import { isSnapshotValid } from "../src/lib/snapshotRules.js";

test("busca salva vale por um dia e até 5% de variação", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const saved = (savedAt, price = 100) => ({ savedAt, asset: { price } });
  const recent = saved("2026-12-23T13:00:00Z");
  assert.deepEqual([100, 105, 95, 105.1, 94.9].map((price) => isSnapshotValid(recent, price, now)), [true, true, true, false, false]);
  assert.equal(isSnapshotValid(saved("2026-12-23T11:00:00Z"), 100, now), false);
  assert.equal(isSnapshotValid(saved("2027-01-01T00:00:00Z"), 100, now), false);
  assert.equal(isSnapshotValid(saved("x"), 100, now), false);
  assert.equal(isSnapshotValid(null, 100, now), false);
});
