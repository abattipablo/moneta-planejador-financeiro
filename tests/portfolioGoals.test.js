import assert from "node:assert/strict";
import test from "node:test";
import { projectPortfolio } from "../src/lib/portfolioGoals.js";

test("projeção usa taxa anual efetiva e aporte ao fim do mês", () => {
  assert.equal(projectPortfolio(1000, 100, 0, 12), 2200);
  assert.ok(Math.abs(projectPortfolio(1000, 0, 12, 12) - 1120) < 1e-8);
  const annual = ((1.01 ** 12) - 1) * 100;
  assert.ok(Math.abs(projectPortfolio(1000, 100, annual, 1) - 1110) < 1e-8);
});
