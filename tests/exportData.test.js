import assert from "node:assert/strict";
import test from "node:test";
import { buildExportCsv, buildExportRows, filterExportRows, getExportRange, summarizeExport } from "../src/lib/exportData.js";

const rows = buildExportRows({
  accounts: [{ id: "a", name: "Banco" }, { id: "b", name: "Cartão" }],
  investments: [{ id: "i", name: "Bitcoin", ticker: "BTC", type: "Criptomoedas" }],
  transactions: [
    { accountId: "a", type: "income", category: "Salário", date: "2026-12-01", value: 5000, description: "Salário" },
    { accountId: "b", type: "expense", category: "Lazer", date: "2026-12-31", value: 80.5, description: "Cinema" },
    { accountId: "a", type: "expense", category: "Outros", date: "2026-12-10", value: 900, description: "Fatura", classification: "bill" },
  ],
  operations: [
    { investmentId: "i", operationType: "buy", operationDate: "2026-11-30", quantity: 0.00000001, unitPrice: 500000 },
    { investmentId: "i", operationType: "sell", operationDate: "2026-12-05", quantity: 10, unitPrice: 20 },
  ],
  fixedIncome: [{ name: "CDB", issuer: "Banco", category: "CDB", purchaseDate: "2026-12-02", amountInvested: 1000, maturityDate: "2027-12-02" }],
  dividends: [{ assetLabel: "BTC", paymentDate: "2026-12-30", amount: 12, eligibleQuantity: 10, amountPerUnit: 1.2, isExpected: true, source: "market" }],
});

test("períodos prontos respeitam a virada do ano e o último dia do mês", () => {
  assert.deepEqual(getExportRange("last-month", "2026-01-15"), { start: "2025-12-01", end: "2025-12-31" });
  assert.deepEqual(getExportRange("month", "2028-02-10"), { start: "2028-02-01", end: "2028-02-29" });
  assert.deepEqual(getExportRange("12-months", "2026-12-26"), { start: "2026-01-01", end: "2026-12-31" });
  assert.deepEqual(getExportRange("all", "2026-12-26"), { start: "", end: "" });
});

test("filtra por data incluindo os dois extremos e deixa a fatura paga de fora", () => {
  const range = { start: "2026-12-01", end: "2026-12-31" };
  const totals = summarizeExport(filterExportRows(rows, range));
  assert.deepEqual(totals.income, { count: 1, total: 5000 });
  assert.deepEqual(totals.expense, { count: 1, total: 80.5 });
  assert.equal(totals.buy.count, 0);
  assert.equal(totals.fixed.total, 1000);
  assert.equal(summarizeExport(filterExportRows(rows, { ...range, includeOutside: true })).expense.total, 980.5);
});

test("conta e categoria filtram lançamentos; ativo filtra a carteira", () => {
  const byAccount = summarizeExport(filterExportRows(rows, { accountId: "b", category: "Lazer" }));
  assert.deepEqual([byAccount.income.count, byAccount.expense.count, byAccount.sell.count], [0, 1, 1]);
  const byAsset = summarizeExport(filterExportRows(rows, { asset: "CDB" }));
  assert.deepEqual([byAsset.income.count, byAsset.fixed.count, byAsset.dividend.count], [1, 1, 0]);
});

test("o arquivo usa sinais, vírgula decimal e não perde quantidades pequenas", () => {
  const lines = buildExportCsv(rows).split("\r\n");
  assert.equal(lines.length, rows.length + 1);
  assert.ok(lines.includes('"31/12/2026";"Despesa";"Cinema";"Lazer";"Cartão";"";;;-80,50;"Conta no orçamento";""'));
  assert.ok(lines.includes('"05/12/2026";"Venda";"Bitcoin";"Criptomoedas";"";"BTC";10;20;200,00;"";""'));
  assert.ok(lines.includes('"30/12/2026";"Provento";"Bitcoin";"Criptomoedas";"";"BTC";10;1,2;12,00;"A receber";"Calculado pelo Moneta"'));
  assert.match(lines.at(-1), /;0,00000001;500000;-0,01;/);
});
