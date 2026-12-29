import assert from "node:assert/strict";
import test from "node:test";
import { readBankFeed } from "../src/lib/bankImport.js";
import { listInstallments } from "../src/lib/installments.js";

const load = (installments, due = "2026-12-10") => ({
  id: "c", name: "Cartão", bankInfo: readBankFeed({ accounts: [], cards: [{ id: "c1", name: "Cartão", transactions: [], due, installments }] })[0].info,
});

test("mostra parcela, total, quanto falta e o mês da última, virando o ano", () => {
  const items = listInstallments([load([
    { id: "a", description: "Loja A", amount: 1050, number: 2, count: 10 },
    { id: "b", description: "Loja B", amount: 3333, number: 3, count: 3 },
    { id: "ruim", description: "Sem número", amount: 100, count: 3 },
    { id: "ruim2", description: "Passou do fim", amount: 100, number: 4, count: 3 },
  ])]);
  assert.deepEqual(items.map(({ name, number, count, amount, total, remaining, lastMonth }) => [name, number, count, amount, total, remaining, lastMonth]), [
    ["Loja B", 3, 3, 33.33, 99.99, 33.33, "2026-12"],
    ["Loja A", 2, 10, 10.5, 105, 94.5, "2027-08"],
  ]);
});

test("aceita cartão sem vencimento, API antiga e conta sem banco", () => {
  assert.equal(listInstallments([load([{ id: "a", amount: 100, number: 1, count: 2 }], null)])[0].lastMonth, null);
  assert.equal(load(undefined).bankInfo.installments, null);
  assert.deepEqual(listInstallments([load(undefined), { id: "x", bankInfo: null }]), []);
});
