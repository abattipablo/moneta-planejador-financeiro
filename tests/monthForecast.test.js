import assert from "node:assert/strict";
import test from "node:test";
import { findRecurringIncome, forecastMonth } from "../src/lib/monthForecast.js";

const row = (date, value, type, description, extra = {}) => ({ id: `${date}${description}`, accountId: "conta", category: "Outros", date, value, type, description, ...extra });
const months = ["2026-08", "2026-09", "2026-10", "2026-11"];
const salary = months.flatMap((month) => [row(`${month}-05`, 2000, "income", "Empresa"), row(`${month}-28`, 1000, "income", "Empresa")]);

test("soma saldo, receitas, faturas, recorrências, proventos e dia a dia", () => {
  const transactions = [
    ...salary, row("2026-12-05", 2000, "income", "Empresa"),
    ...months.map((month) => row(`${month}-26`, 100, "expense", "Internet")),
    ...months.map((month) => row(`${month}-10`, 300, "expense", `Mercado ${month}`, { description: month === "2026-08" ? "Feira" : `Loja ${"abcd"[months.indexOf(month)]}` })),
    // Assinatura no cartão já está na fatura e não pode contar de novo.
    ...months.map((month) => row(`${month}-27`, 50, "expense", "Streaming", { accountId: "cartao" })),
    row("2026-12-30", 80, "expense", "Dentista"),
  ];
  const accounts = [
    { id: "conta", name: "Conta", type: "Conta corrente", openingBalance: 0 },
    { id: "cartao", name: "Cartão", type: "Cartão de crédito", bankInfo: { bills: [{ due: "2026-12-29", total: 40000, paid: 0 }] } },
  ];
  const dividends = [
    { id: "a", assetLabel: "TEST3", paymentDate: "2026-12-29", amount: 25 },
    { id: "b", assetLabel: "TEST3", paymentDate: "2026-12-20", amount: 99 }, { id: "c", assetLabel: "TEST3", paymentDate: "2027-01-10", amount: 99 },
  ];
  const result = forecastMonth({ accounts, transactions, dividends, today: "2026-12-24" });
  assert.equal(result.end, "2026-12-31");
  assert.equal(result.balance, 14000 - 400 - 1200);
  assert.deepEqual(result.lines.map((line) => [line.key, line.amount]), [
    ["income", 1000], ["dividends", 25], ["bills", -400], ["recurring", -100], ["scheduled", -80], ["everyday", -70],
  ]);
  assert.equal(result.total, 12400 + 1000 + 25 - 400 - 100 - 80 - 70);
});

test("receita só se repete com três meses e não volta depois de recebida", () => {
  assert.deepEqual(findRecurringIncome(salary, "2026-12-03").map((item) => [item.amount, item.date]), [[3000, "2026-12-28"]]);
  assert.equal(findRecurringIncome([...salary, row("2026-12-05", 2950, "income", "Empresa")], "2026-12-24").length, 0);
  assert.equal(findRecurringIncome(salary.filter((item) => item.date > "2026-10"), "2026-12-24").length, 0);
});
