import assert from "node:assert/strict";
import test from "node:test";
import { suggestBudgets } from "../src/lib/budgets.js";
import { countsInBudget, expensesByCategory, findRecurring, signedValue, sumOwnExpense, sumType } from "../src/lib/finance.js";
import { listInstallments } from "../src/lib/installments.js";
import { applySharing, correctBankRows, findPayers, guessPayers, readSharing } from "../src/lib/ownership.js";

let count = 0;
const row = (date, value, type, description, extra = {}) => {
  const id = `r${count += 1}`;
  return { id, externalId: id, accountId: "a", classification: "ordinary", category: "Compras", date, value, type, description, ...extra };
};
const buy = (date, value, description = "Loja", extra) => row(date, value, "expense", description, { accountId: "k", method: "credit", ...extra });
const pix = (date, value, name = "Ana Souza") => row(date, value, "income", `Pix recebido de ${name}`, { category: "Pix e transferências", method: "pix" });
const people = [{ key: "ana souza", name: "Ana Souza" }];
const byId = (rows, item) => rows.find((other) => other.id === item.id);

test("corrige título comprado, salário por portabilidade e dinheiro entre contas próprias", () => {
  const cdb = row("2026-10-14", 7150, "expense", "COMPRA CDB | CDB BANCO - OUT/2028");
  const salary = row("2026-10-06", 4850, "income", "Salário recebido", { classification: "transfer", category: "Transferência" });
  const out = row("2026-10-08", 900, "expense", "Transferência enviada", { classification: "transfer", category: "Transferência" });
  const into = row("2026-10-08", 900, "income", "TED BCO 1 - RECEBIMENTO DE TED", { accountId: "b", category: "Pix e transferências" });
  const rent = row("2026-10-08", 900, "income", "Transferência Recebida|INQUILINO", { accountId: "n", category: "Pix e transferências" });
  const rows = correctBankRows([cdb, salary, out, into, rent]);
  assert.deepEqual([rows[0].type, rows[0].category], ["investment", "Investimentos"]);
  assert.deepEqual([rows[1].classification, rows[1].category], ["ordinary", "Salário"]);
  assert.equal(rows[3].classification, "transfer");
  assert.equal(rows[4].classification, "ordinary", "aluguel do mesmo valor continua receita");
  // Salário que veio de outra conta conectada já aparece lá: não conta duas vezes.
  const twice = correctBankRows([salary, { ...out, accountId: "z", date: "2026-10-06", value: 4850 }]);
  assert.equal(twice[0].classification, "transfer");
  const typed = { ...cdb, externalId: null };
  assert.equal(correctBankRows([typed])[0], typed, "não mexe no que foi digitado");
});

test("Pix devolvido anula a compra", () => {
  const sent = row("2026-10-16", 422.45, "expense", "Pix enviado para Loja Exemplo", { category: "Pix e transferências" });
  const back = row("2026-10-21", 422.45, "income", "Pix devolvido de Loja Exemplo", { category: "Reembolsos" });
  const rows = correctBankRows([sent, back]);
  assert.deepEqual([sumType(rows, "expense"), sumType(rows, "income")], [0, 0]);
});

test("Pix de quem paga de volta anula a compra igual e o resto desconta do total, sem mudar o saldo", () => {
  const rounded = buy("2026-11-04", 58.77);
  const market = buy("2026-11-05", 300);
  const rows = [rounded, market, pix("2026-11-06", 59), pix("2026-11-20", 100), pix("2026-11-21", 500, "Cliente Um")];
  const result = applySharing(rows, { people });
  assert.equal(byId(result, rounded).paidBackBy, "Ana Souza");
  assert.equal(sumOwnExpense(result), 200);
  assert.equal(sumType(result, "income"), 500);
  assert.deepEqual(expensesByCategory(result), [{ category: "Compras", total: 300 }]);
  assert.equal(result.reduce((sum, item) => sum + signedValue(item), 0), rows.reduce((sum, item) => sum + signedValue(item), 0));
  const kept = applySharing(rows, { people, mine: [rounded.id] });
  assert.equal(byId(kept, rounded).paidBackBy, undefined);
  assert.ok(Math.abs(sumOwnExpense(kept) - 199.77) < 0.001, "desfazer muda a compra, não o total");
  assert.equal(applySharing(rows, null), rows);
  // Cada Pix quita uma compra só.
  const same = applySharing([buy("2026-11-04", 50), buy("2026-11-05", 50), pix("2026-11-06", 50)], { people });
  assert.equal(sumOwnExpense(same), 50);
});

test("compra parcelada de outra pessoa ou dividida vale para todas as parcelas, sem descontar o Pix de novo", () => {
  const installments = [{ accountId: "k", name: "loja parcelada", count: 10, amount: 100, own: 40 }];
  const rows = [buy("2026-10-05", 101, "LOJA PARCELADA 02/10"), buy("2026-11-05", 100, "LOJA PARCELADA 03/10"), buy("2026-11-05", 100, "LOJA PARCELADA", { accountId: "outra" }), buy("2026-11-05", 30, "LOJA PARCELADA")];
  const total = (extra) => sumOwnExpense(applySharing([...rows, ...extra], { people, installments }));
  assert.equal(total([]), 40 + 40 + 100 + 30);
  assert.equal(total([pix("2026-11-10", 60)]), 210, "o Pix paga a parte já separada");
  assert.equal(total([pix("2026-11-10", 150)]), 181, "só o que passa das partes desconta");
  const accounts = [{ id: "k", name: "Cartão", bankInfo: { due: "2026-12-10", installments: [{ id: "i", description: "Loja Parcelada", amount: 10000, number: 4, count: 10 }] } }];
  const [item] = listInstallments(accounts, installments);
  assert.deepEqual([item.own, item.target], [40, { accountId: "k", name: "loja parcelada", count: 10, amount: 100 }]);
  assert.equal(listInstallments(accounts)[0].own, 100);
});

test("sugere só pessoas que mandaram Pix mais de uma vez e marca quem pagou o valor de uma compra", () => {
  const rows = [buy("2026-11-04", 58.77), pix("2026-11-06", 59), pix("2026-11-20", 100), pix("2026-11-20", 10, "Bia Lima"), pix("2026-11-21", 777, "Bia Lima"),
    pix("2026-11-21", 5, "Uma Vez"), pix("2026-11-21", 5, "Loja Ltda"), pix("2026-11-22", 5, "Loja Ltda")];
  const payers = findPayers(rows, "2026-12-01");
  assert.deepEqual(payers.map((item) => [item.name, item.count]), [["Bia Lima", 2], ["Ana Souza", 2]]);
  assert.deepEqual(guessPayers(rows, payers), ["ana souza"]);
  assert.equal(findPayers(applySharing(rows, { people }), "2026-12-01").length, 2, "quem já foi marcado continua na lista");
  assert.deepEqual(readSharing("estragado"), { people: [], dismissed: [], mine: [], installments: [] });
});

test("sugestão de limites desconta devoluções do cartão, preserva contas fixas e cabe na renda", () => {
  const month = (name) => [
    row(`${name}-05`, 1000, "income", "Salário", { category: "Salário" }), row(`${name}-06`, 400, "expense", "Condomínio", { category: "Moradia" }),
    buy(`${name}-07`, 500, "Mercado", { category: "Supermercado" }),
  ];
  const rows = [...month("2026-10"), ...month("2026-11"), pix("2026-10-20", 250), pix("2026-11-20", 250)];
  const suggest = (items) => suggestBudgets({ transactions: items, monthBudgets: [], currentMonth: "2026-12" });
  const limits = (result) => Object.fromEntries(result.suggestions.map((item) => [item.category, item.limitAmount]));
  assert.deepEqual(limits(suggest(applySharing(rows, { people }))), { Moradia: 400, Supermercado: 250 });
  const heavy = suggest([...rows, buy("2026-10-09", 3000), buy("2026-11-09", 3000)]);
  assert.equal(heavy.isReduced, true);
  assert.ok(heavy.suggestions.reduce((sum, item) => sum + item.limitAmount, 0) <= 1000);
});

test("cobrança mensal paga por outra pessoa continua nas recorrências", () => {
  const rows = ["2026-09", "2026-10", "2026-11"].map((name) => buy(`${name}-17`, 120, "Conta Vivo"));
  const result = applySharing([...rows, pix("2026-10-18", 120)], { people });
  assert.equal(result.filter((item) => item.type === "expense").every(countsInBudget), true);
  assert.equal(findRecurring(result, "2026-12-01").length, 1);
});
