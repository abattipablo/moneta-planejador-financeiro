import assert from "node:assert/strict";
import test from "node:test";
import { planB3Import, resolveB3Import } from "../src/lib/b3Import.js";
import { readBankInvestments } from "../src/lib/bankInvestments.js";
import { getBondName } from "../src/lib/bondName.js";

test("mostra o nome comercial do Tesouro e encurta o emissor", () => {
  const treasury = (name, maturityDate) => getBondName({ category: "Tesouro Direto", name, maturityDate });
  assert.equal(treasury("NTNB PRINC", "2032-08-15"), "Tesouro IPCA+ 2032");
  assert.equal(treasury("LTN jan-32", "2032-01-01"), "Tesouro Prefixado 2032");
  assert.equal(treasury("NTN-B1 dez-84", "2084-12-15"), "Tesouro Renda+ 2065");
  assert.equal(treasury("Tesouro Selic 2029", "2029-03-01"), "Tesouro Selic 2029");
  const cdb = (name) => getBondName({ category: "CDB", name });
  assert.equal(cdb("CDB - BANCO XP S.A"), "CDB BANCO XP");
  assert.equal(cdb("CDB - NU FINANCEIRA S.A. - SOCIEDADE DE CREDITO, FINANCIAMENTO E INVESTIMENTO"), "CDB NU FINANCEIRA");
  assert.equal(cdb("CDB - CLOUDWALK FINANCEIRA S.A. CREDITO, FINANCIAMENTO E INVESTIMENTO"), "CDB CLOUDWALK FINANCEIRA");
  assert.equal(cdb("Caixinha"), "Caixinha");
});

test("corrige ETF que veio como ação e completa a posição importada sem preço médio", () => {
  const today = "2026-12-23";
  const none = { prices: {}, types: {}, bonds: {} };
  const equity = (code, quantity, trades = []) => ({
    name: code, code, type: "EQUITY", subtype: "STOCK", quantity, gross: quantity * 10, net: quantity * 10, trades,
  });
  const content = readBankInvestments({ investments: [
    equity("GPUS11", 20), equity("BBAS3", 100, [{ date: "2026-05-04", side: "buy", quantity: 50, price: 21 }]),
  ] }, today);
  const plan = planB3Import(content, {
    investments: [
      { id: "g", ticker: "GPUS11", name: "GPUS11", type: "Ações" },
      { id: "b", ticker: "BBAS3", name: "BBAS3", type: "Ações" },
    ],
    investmentOperations: [
      { investmentId: "g", operationType: "buy", quantity: 20, unitPrice: 100, operationDate: "2026-04-01" },
      { investmentId: "b", operationType: "buy", quantity: 50, unitPrice: 21, operationDate: "2026-05-04" },
    ],
    fixedIncomeInvestments: [], payments: [],
  }, today);
  assert.deepEqual(plan.openings.map((item) => [item.ticker, item.quantity, item.date]), [["BBAS3", 50, "2026-05-03"]]);
  const first = resolveB3Import(plan, none);
  assert.deepEqual([first.operations.length, first.unpricedAssets], [0, ["BBAS3"]]);
  assert.deepEqual(first.typeChanges.map((item) => [item.id, item.type]), [["g", "ETFs"]]);
  assert.equal(resolveB3Import(plan, { ...none, prices: { BBAS3: "24" } }).operations[0].quantity, 50);
});

test("ignora as taxas e fecha com o preço médio da corretora", () => {
  const today = "2026-12-23";
  const trades = [1, 2].map(() => ({ date: "2026-07-23", side: "buy", quantity: 3, price: 21.5, fees: 12 }));
  const content = readBankInvestments({ investments: [
    { name: "TIMS3", code: "TIMS3", type: "EQUITY", subtype: "STOCK", quantity: 10, gross: 215, net: 215, trades },
  ] }, today);
  const operation = (id, fees, quantity = 6) => ({
    id, investmentId: "t", operationType: "buy", quantity, unitPrice: 21.5, fees, operationDate: "2026-07-23",
  });
  const plan = (...investmentOperations) => planB3Import(content, {
    investments: [{ id: "t", ticker: "TIMS3", name: "TIMS3", type: "Ações" }], investmentOperations,
    fixedIncomeInvestments: [], payments: [],
  }, today);
  const answers = (average) => ({ prices: { TIMS3: average }, types: {}, bonds: {} });
  const [opening] = resolveB3Import(plan(operation("importada", 24)), answers("20")).operations;
  // 6 a 21,50 mais 4 ao preço calculado dão média 20.
  assert.deepEqual([opening.quantity, opening.unitPrice], [4, 17.75]);
  assert.deepEqual(resolveB3Import(plan(operation("importada", 24)), answers("5")).unpricedAssets, ["TIMS3"]);
});
