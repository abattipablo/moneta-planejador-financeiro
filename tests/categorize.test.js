import assert from "node:assert/strict";
import test from "node:test";
import { classify, classifyWithHistory, groupUncategorized, learnCategories } from "../src/lib/categorize.js";

const check = (direction, cases) => {
  for (const [description, expected, category] of cases) {
    const result = classify({ description, direction, category });
    assert.equal(result.classification === "transfer" ? "Resgate" : result.category, expected, description);
  }
};

test("entende entradas: rendimento, provento, reembolso, resgate e salário", () => {
  check("income", [
    ["Rendimento da conta", "Rendimentos"], ["REND PAGO APLIC AUT MAIS", "Rendimentos"], ["Rendimentos", "Rendimentos"],
    ["RENDIMENTO MXRF11", "Proventos"], ["Rendimento FII HGLG", "Proventos"], ["DIVIDENDOS PETR4", "Proventos"],
    ["CRED JCP ITSA4", "Proventos"], ["Juros sobre capital próprio", "Proventos"],
    ["Estorno de compra", "Reembolsos"], ["Pix devolvido", "Reembolsos"], ["Cashback", "Reembolsos"],
    ["Resgate RDB", "Resgate"], ["Crédito", "Resgate", "Fixed income"], ["Crédito", "Rendimentos", "Proceeds interests and dividends"],
    ["PAGTO SALARIO", "Salário"], ["Crédito em conta", "Salário", "Salary"],
    ["Transferência recebida pelo Pix JOAO SILVA", "Pix e transferências"], ["Depósito", "Outros"],
  ]);
});

test("entende saídas pelo nome do lugar e usa a pista do banco quando o nome não ajuda", () => {
  check("purchase", [
    ["IFOOD *LANCHES", "Alimentação"], ["ANDREAZZA SUPERMERCADOS", "Supermercado"], ["MERCADO LIVRE*VENDEDOR", "Compras"],
    ["UBER *TRIP", "Transporte"], ["Posto Ipiranga", "Transporte"], ["PANVEL FARMACIAS", "Saúde"], ["RGE SUL", "Contas da casa"],
    ["Netflix.com", "Assinaturas"], ["IOF compra internacional", "Impostos e taxas"], ["UNIFTEC", "Educação"],
    ["Aplicação RDB", "Investimentos"], ["Loja XPTO", "Compras"], ["ABC LTDA", "Supermercado", "Supermarkets"],
    ["Pix enviado MARIA", "Pix e transferências"], ["Pix enviado ANA CLARO RENNER", "Pix e transferências"], ["RENNER 123", "Compras"], ["ABC LTDA", "Outros"],
    ["Pix enviado Farmacia Sao Joao", "Saúde"],
  ]);
  assert.equal(classify({ description: "Aplicação RDB", direction: "purchase" }).type, "investment");
});

test("a escolha do usuário vence a regra automática", () => {
  const learned = learnCategories([
    { type: "expense", category: "Lazer", description: "Uber *Trip", date: "2026-12-01" },
    { type: "expense", category: "Outros", description: "ABC", date: "2026-12-01" },
  ]);
  assert.equal(classifyWithHistory({ description: "UBER TRIP", direction: "purchase" }, learned).category, "Lazer");
  assert.equal(classifyWithHistory({ description: "ABC", direction: "purchase" }, learned).category, "Outros");
});

test("agrupa Outros por lugar, com sugestões primeiro e sem misturar entrada com saída", () => {
  const item = (id, description, type = "expense", extra = {}) => ({ id, description, type, value: 10.1, category: "Outros", classification: "ordinary", date: "2026-12-01", ...extra });
  const groups = groupUncategorized([
    item("1", "Coisa Estranha"), item("2", "Coisa Estranha"), item("3", "Coisa Estranha", "income"),
    item("4", "Rendimento líquido", "income"), item("5", "Resgate de fundo", "income"),
    item("6", "Pix", "expense", { classification: "transfer" }), item("7", "X", "expense", { category: "Lazer" }),
  ]);
  assert.deepEqual(groups.slice(0, 2).map((group) => group.suggestion).sort(), ["Rendimentos", "Resgate"]);
  assert.deepEqual(groups[2], { ...groups[2], ids: ["1", "2"], total: 20.2, suggestion: "Outros" });
  assert.equal(groups.length, 4);
});
