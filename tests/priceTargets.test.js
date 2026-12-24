import assert from "node:assert/strict";
import test from "node:test";
import { changePriceTarget, readPriceTargets } from "../src/lib/priceTargets.js";
import { allTools, runTool } from "../src/lib/tools.js";

test("lê só preços válidos do perfil", () => {
  assert.deepEqual(readPriceTargets(undefined), {});
  assert.deepEqual(readPriceTargets({ price_targets: [1] }), {});
  assert.deepEqual(readPriceTargets({ price_targets: { AAAA3: { price: 10, source: "bazin", date: "2026-01-02" }, BBBB3: { price: -1 }, CCCC3: null, DDDD3: { price: "7.5", source: "toString" } } }), {
    AAAA3: { price: 10, source: "bazin", date: "2026-01-02" }, DDDD3: { price: 7.5, source: "manual", date: null },
  });
});

test("salva, troca e remove sem mexer nos outros ativos", () => {
  const first = { AAAA3: { price: 1 }, BBBB3: { price: 2 } };
  assert.deepEqual(changePriceTarget(first, "AAAA3", { price: 3 }), { AAAA3: { price: 3 }, BBBB3: { price: 2 } });
  assert.deepEqual(changePriceTarget(first, "AAAA3", null), { BBBB3: { price: 2 } });
  const full = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`T${index}`, { price: 1 }]));
  assert.throws(() => changePriceTarget(full, "NOVO3", { price: 1 }), /100/);
  assert.equal(Object.keys(changePriceTarget(full, "T1", { price: 2 })).length, 100);
});

test("calculadoras informam o preço e o método para salvar", () => {
  const run = (key, values) => runTool(allTools.find((tool) => tool.key === key), values).targets;
  assert.deepEqual(run("fii", { dividends: "12", wanted: "10" }), [{ price: 120, source: "yield" }]);
  assert.deepEqual(run("stock", { dividends: "3", wanted: "6" }), [{ price: 50, source: "bazin" }]);
  assert.deepEqual(run("stock", { dividends: "3", wanted: "6", earnings: "2", bookValue: "10" }).map((item) => item.source), ["graham", "bazin"]);
});
