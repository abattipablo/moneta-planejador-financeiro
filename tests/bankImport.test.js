import assert from "node:assert/strict";
import test from "node:test";
import { getOpeningBalance, getPendingTransactions, planBankImport, readBankFeed } from "../src/lib/bankImport.js";
import { getAccountBalance } from "../src/lib/finance.js";

const row = (id, extra = {}) =>
  ({ id, date: "2026-12-10", amount: 1990, direction: "purchase", description: "Compra", classification: "ordinary", ...extra });
const accounts = [{ id: "conta", bankId: "b1" }, { id: "cartao", bankId: "c1" }];
const feed = (bank = [], card = []) => readBankFeed({
  accounts: [{ id: "b1", name: "Banco", balance: 10000, transactions: bank }],
  cards: [{ id: "c1", name: "Cartão", transactions: card, bills: [], limit: 1 }],
});

test("converte centavos, sugere categoria e separa transferência, fatura e investimento", () => {
  const { inserts } = planBankImport(feed([
    row("mercado", { category: "Supermarkets" }),
    row("fatura", { classification: "bill" }),
    row("propria", { classification: "transfer", direction: "income" }),
    row("cdb", { category: "Fixed income" }),
    row("resgate", { category: "Fixed income", direction: "income" }),
    row("salario", { category: "Salary", direction: "income" }),
  ], [row("uber", { category: "Taxi and ride-hailing" })]), accounts, []);
  assert.deepEqual(inserts.map((item) => [item.external_id, item.account_id, item.type, item.classification, item.category, item.value]), [
    ["mercado", "conta", "expense", "ordinary", "Supermercado", 19.9],
    ["fatura", "conta", "expense", "bill", "Pagamento de fatura", 19.9],
    ["propria", "conta", "income", "transfer", "Transferência", 19.9],
    ["cdb", "conta", "investment", "ordinary", "Investimentos", 19.9],
    ["resgate", "conta", "income", "transfer", "Transferência", 19.9],
    ["salario", "conta", "income", "ordinary", "Salário", 19.9],
    ["uber", "cartao", "expense", "ordinary", "Transporte", 19.9],
  ]);
});

test("não repete o que já entrou, reconhece o digitado à mão e ignora conta sem vínculo", () => {
  const existing = [
    { id: "1", externalId: "antigo", accountId: "conta", date: "2026-12-10", value: 19.9, type: "expense", category: "Lazer", description: "Compra" },
    { id: "2", accountId: "conta", date: "2026-12-10", value: 19.9, type: "expense", category: "Lazer", description: "Almoço" },
  ];
  const plan = planBankImport(feed([row("antigo"), row("novo"), row("outro"), row("outro")]), accounts, existing);
  assert.deepEqual(plan.matches.map((item) => [item.id, item.values.external_id]), [["2", "novo"]]);
  assert.deepEqual(plan.inserts.map((item) => item.external_id), ["outro"]);
  assert.equal(planBankImport(feed([row("x")]), [], []).inserts.length, 0);
});

test("usa a categoria corrigida pelo usuário para o mesmo estabelecimento", () => {
  const existing = [{ id: "1", externalId: "a", accountId: "conta", date: "2026-11-10", value: 5, type: "expense", category: "Saúde", description: "PIX 1234", counterpart: "Padaria Sol" }];
  const { inserts } = planBankImport(feed([row("b", { counterpart: "PADARIA  SOL", category: "Eating out" })]), accounts, existing);
  assert.equal(inserts[0].category, "Saúde");
});

test("saldo inicial faz a conta fechar com o banco, inclusive no negativo", () => {
  const items = [{ accountId: "conta", date: "2026-12-10", value: 19.9, type: "expense" }];
  for (const balance of [100, -35.42]) {
    const openingBalance = getOpeningBalance({ id: "conta" }, balance, items, "2026-12-23");
    assert.equal(getAccountBalance({ id: "conta", openingBalance }, items, "2026-12-23"), balance);
  }
});

test("recusa resposta em formato inesperado", () => {
  assert.throws(() => readBankFeed({ error: "x" }), /formato inesperado/);
  assert.equal(feed([row("ruim", { amount: 1.5 }), row("sem-data", { date: null })])[0].transactions.length, 0);
});

test("compra pendente aparece uma vez só e some quando a confirmada chega ou já foi digitada", () => {
  const load = (pending) => readBankFeed({ accounts: [], cards: [{ id: "c1", name: "Cartão", transactions: [], pending }] })[0].info;
  const bankInfo = load([row("p1", { category: "Groceries" }), row("p2", { amount: 500 }), row("ruim", { amount: 1.5 })]);
  const card = [{ id: "cartao", bankInfo }];
  const pending = getPendingTransactions(card, []);
  assert.deepEqual(pending.map((item) => [item.externalId, item.value, item.type, item.accountId, item.isPending]), [
    ["p1", 19.9, "expense", "cartao", true], ["p2", 5, "expense", "cartao", true],
  ]);
  const confirmed = { id: "1", externalId: "p1", accountId: "cartao", date: "2026-12-10", value: 19.9, type: "expense", category: "Outros", description: "Compra" };
  const typed = { ...confirmed, id: "2", externalId: null, value: 5 };
  assert.deepEqual(getPendingTransactions(card, [confirmed, typed]), []);
  assert.equal(load(undefined).pending, null);
  assert.deepEqual(getPendingTransactions([{ id: "x", bankInfo: null }, { id: "y", bankInfo: load(undefined) }], []), []);
});
