import assert from "node:assert/strict";
import test from "node:test";
import { planB3Import, resolveB3Import } from "../src/lib/b3Import.js";
import { readBankInvestments } from "../src/lib/bankInvestments.js";

const today = "2026-12-23";
const none = { prices: {}, types: {}, bonds: {} };
const empty = { investments: [], investmentOperations: [], fixedIncomeInvestments: [], payments: [] };
const equity = (code, quantity, extra = {}) => ({ id: code, name: code, code, type: "EQUITY", subtype: "STOCK", currency: "BRL", quantity, price: 10, gross: quantity * 10, net: quantity * 10, invested: null, trades: [], payments: [], ...extra });
const bond = (name, net, extra = {}) => ({ id: name, name, type: "FIXED_INCOME", subtype: "CDB", currency: "BRL", net, gross: net, invested: null, issuer: "NU", issueDate: "2026-03-02", dueDate: "2028-03-02", rateType: "CDI", ...extra });
const read = (...investments) => readBankInvestments({ investments }, today);

test("monta a posição com o histórico e pede preço só do que falta", () => {
  const content = read(
    equity("PETR4", 100, { invested: 3000, trades: [{ date: "2026-05-04", side: "buy", quantity: 40, price: 31, fees: 1.5 }], payments: [{ date: "2026-06-15", amount: 12.345 }] }),
    equity("HGLG11", 5, { subtype: "REAL_ESTATE_FUND" }), equity("PETRA30", 1, { subtype: "OPTION" }),
    equity("AAPL", 2, { currency: "USD" }), equity("VALE3", 9, { historyUnavailable: true }),
  );
  assert.deepEqual([content.count, content.unsupported, content.failed], [3, ["PETRA30", "AAPL"], ["VALE3"]]);
  const plan = planB3Import(content, empty, today);
  assert.deepEqual(plan.openings.map((item) => [item.ticker, item.type, item.quantity, item.date, item.averagePrice]), [
    ["PETR4", "Ações", 60, "2026-05-03", 30], ["HGLG11", "Fundos imobiliários", 5, today, null],
  ]);
  assert.deepEqual(resolveB3Import(plan, none).operations.map((item) => [item.ticker, item.quantity, item.unitPrice]), [["PETR4", 60, 29.33333333], ["PETR4", 40, 31]]);
  assert.deepEqual(plan.payments, [{ assetLabel: "PETR4", paymentDate: "2026-06-15", status: "received", amount: 12.35 }]);
});

test("ignora direito de subscrição e reconhece fundo e ETF informados como ação", () => {
  const content = read(equity("GARE12", 24), equity("PSEC11", 12), equity("GPUS11", 20), equity("TAEE11", 21), equity("ITUB4", 20));
  assert.deepEqual([content.rights, content.count, content.total], [["GARE12"], 4, 730]);
  assert.deepEqual(content.positions.map((item) => [item.ticker, item.type]), [
    ["PSEC11", "Fundos imobiliários"], ["GPUS11", "ETFs"], ["TAEE11", "Ações"], ["ITUB4", "Ações"],
  ]);
  const saved = { ...empty, investments: [{ id: "p", ticker: "PSEC11", name: "PSEC11", type: "Ações" }] };
  assert.deepEqual(planB3Import(content, saved, today).typeChanges.map((item) => [item.ticker, item.type]), [["PSEC11", "Fundos imobiliários"]]);
});

test("não dobra a posição que já bate com o banco e completa a que não bate", () => {
  const trades = [{ date: "2026-05-04", side: "buy", quantity: 40, price: 31 }];
  const state = (quantity) => ({ ...empty, investments: [{ id: "i", ticker: "PETR4", name: "P", type: "Ações" }], investmentOperations: [{ investmentId: "i", operationDate: "2025-01-02", operationType: "buy", quantity }] });
  const same = planB3Import(read(equity("PETR4", 100, { trades })), state(100), today);
  assert.deepEqual([same.operations.length, same.openings.length, same.surplus.length, same.repeated], [0, 0, 0, 1]);
  const short = planB3Import(read(equity("PETR4", 100, { trades })), state(60), today);
  assert.deepEqual([short.operations.length, short.openings.length, short.surplus.length], [1, 0, 0]);
  assert.deepEqual(planB3Import(read(bond("X", 1)), state(60), today).missingAssets, ["PETR4"]);
});

test("classifica renda fixa e fundos e acompanha o valor aplicado", () => {
  const content = read(
    bond("Caixinha", 108.1, { invested: 100 }), bond("Caixinha", 50, { invested: 40, issueDate: "2026-01-02" }),
    bond("Tesouro IPCA+ 2035", 10, { subtype: "TREASURY", rateType: "IPCA", fixedAnnualRate: 6.1, issuer: null, dueDate: "2035-05-15" }),
    bond("Fundo Multi", 900, { type: "MUTUAL_FUND", subtype: "MULTIMARKET_FUND", rateType: null, dueDate: null }),
  );
  const plan = planB3Import(content, empty, today);
  assert.deepEqual(plan.fixedIncome.map((item) => [item.category, item.indexer, item.annualRate, item.amountInvested, item.currentAmount, item.purchaseDate]), [
    ["CDB", "CDI", 0, 140, 158.1, "2026-01-02"], ["Tesouro Direto", "IPCA", 6.1, null, 10, "2026-03-02"], ["Outro", "Outro", 0, null, 900, today],
  ]);
  const saved = [{ ...plan.fixedIncome[0], id: "a", amountInvested: 100 }];
  const [update] = planB3Import(content, { ...empty, fixedIncomeInvestments: saved }, today).fixedIncome;
  assert.deepEqual([update.existingId, update.amountInvested], ["a", 140]);
  assert.equal(planB3Import(read(bond("Caixinha", 158.1, { invested: 140 })), { ...empty, fixedIncomeInvestments: [{ ...saved[0], amountInvested: 140 }] }, today).fixedIncome.length, 0);
});

test("sugere vincular ao título digitado, aceita recusar e avisa da função antiga", () => {
  const manual = { id: "m", name: "Meu CDB", issuer: "Nubank", category: "CDB", maturityDate: "2028-03-02", currentAmount: 1, amountInvested: 90 };
  const plan = planB3Import(read(bond("CDB NU", 108)), { ...empty, fixedIncomeInvestments: [manual] }, today);
  const [linked] = resolveB3Import(plan, none).fixedIncome;
  assert.deepEqual([linked.existingId, linked.isLinked, linked.name], ["m", true, "CDB NU"]);
  const key = plan.fixedIncome[0].key;
  assert.equal(resolveB3Import(plan, { ...none, bonds: { [key]: { target: "skip" } } }).fixedIncome.length, 0);
  assert.equal(resolveB3Import(plan, { ...none, bonds: { [key]: { target: "new", amountInvested: "100" } } }).fixedIncome[0].existingId, null);
  assert.throws(() => readBankInvestments({ accounts: [] }, today), /antiga/);
});
