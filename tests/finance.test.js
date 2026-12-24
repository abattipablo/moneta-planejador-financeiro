import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCsv, countsInBudget, filterByPeriod, findRecurring, getAccountBalance, getCardBill, getMonthlyGoal, getUpcoming, shiftMonth, sumType,
} from "../src/lib/finance.js";

const today = "2026-12-23";
const spend = (date, value, description = "Netflix", extra = {}) =>
  ({ accountId: "a", type: "expense", category: "Assinaturas", classification: "ordinary", date, value, description, ...extra });

test("transferência, fatura e item desconsiderado mexem no saldo, mas não no gasto", () => {
  const items = [
    spend("2026-12-01", 10.1), spend("2026-12-02", 20.2),
    spend("2026-12-03", 100, "Pix", { classification: "transfer" }),
    spend("2026-12-04", 50, "Fatura", { classification: "bill" }),
    spend("2026-12-05", 5, "Outro", { ignored: true }),
    spend("2026-12-30", 999, "Futuro"),
  ];
  assert.equal(sumType(items.slice(0, 5), "expense"), 30.3);
  assert.equal(getAccountBalance({ id: "a", openingBalance: 200 }, items, today), 14.7);
  assert.equal(countsInBudget({ type: "expense" }), true);
});

test("encontra cobrança mensal e ignora parcelas, compras avulsas e cobrança encerrada", () => {
  const monthly = [spend("2026-10-31", 39.9), spend("2026-11-30", 39.9), spend("2026-12-15", 44.9)];
  assert.deepEqual(findRecurring(monthly, today), [], "15 dias não é um mês");
  const found = findRecurring([
    spend("2026-09-30", 39.9), spend("2026-10-31", 39.9), spend("2026-11-30", 44.9),
    ...["10", "11", "12"].map((month, index) => spend(`2026-${month}-05`, 100, `Loja PARC ${index + 1}/10`)),
    ...["2026-12-01", "2026-12-03", "2026-12-09"].map((date) => spend(date, 20, "Uber")),
    ...["05", "06", "07"].map((month) => spend(`2026-${month}-05`, 80, "Academia")),
  ], today);
  assert.deepEqual(found.map(({ name, amount, change, nextDate }) => ({ name, amount, change, nextDate })), [
    { name: "Netflix", amount: 44.9, change: 5, nextDate: "2026-12-30" },
  ]);
  const [january] = findRecurring([spend("2025-11-30", 9), spend("2025-12-31", 9), spend("2026-01-31", 9)], "2026-02-01");
  assert.equal(january.nextDate, "2026-02-28");
});

test("fatura em aberto desconta o que já foi pago e entra nos próximos vencimentos", () => {
  const card = { id: "c", name: "Cartão", bankInfo: { due: "2026-12-28", estimatedOpen: 1000, bills: [
    { due: "2026-11-28", total: 9000, paid: null }, { due: "2026-12-28", total: 5000, paid: 1500 },
  ] } };
  assert.deepEqual(getCardBill(card, today), { due: "2026-12-28", amount: 35, estimated: false });
  assert.equal(getUpcoming([card], [], today)[0].amount, 35);
  assert.equal(getCardBill({ bankInfo: { bills: [], estimatedOpen: 1000, due: "2026-11-01" } }, today).due, null);
});

test("períodos atravessam a virada do ano e a meta calcula o valor mensal", () => {
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  const items = ["2025-10-31", "2025-11-01", "2026-01-31", "2026-02-01"].map((date) => ({ date }));
  assert.equal(filterByPeriod(items, "range:3", "2026-01-15").length, 2);
  assert.equal(getMonthlyGoal({ targetAmount: 1000, savedAmount: 400, deadline: "2027-03-10" }, today), 200);
  assert.equal(getMonthlyGoal({ targetAmount: 1000, savedAmount: 1000, deadline: "2027-03-10" }, today), null);
});

test("CSV escapa aspas e não deixa descrição virar fórmula", () => {
  const csv = buildCsv([spend("2026-12-01", 1234.5, '=HYPERLINK("x")')], [{ id: "a", name: "Conta" }]);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  assert.match(csv, /;-1234,50;"Sim"/);
});
