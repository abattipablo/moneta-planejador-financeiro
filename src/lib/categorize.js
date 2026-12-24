import { merchantKey, normalizeText } from "./finance.js";

const ordinary = (category, type) => ({ category, type, classification: "ordinary" });
const ticker = /\b[a-z]{4}(?:3|4|5|6|11|34|35)f?\b/;

// Regras de entrada: rendimentos e devoluções não são salário nem "Outros".
const incomeRules = [
  [/\b(dividendos?|jcp|proventos?|juros s(?:obre|\/)? ?(?:o )?(?:capital|cap)|amortizacao)\b/, "Proventos"],
  [/\b(estorno|reembolso|devoluc|devolvid|cashback|ressarcimento|chargeback)/, "Reembolsos"],
  [/\b(salario|folha|pagto sal|proventos? salari|adiantamento salarial|13o|decimo terceiro|ferias|holerite|bolsa (?:estagio|auxilio)|estagio)\b|payroll|salary|wage/, "Salário"],
  [/\brend(?:imentos?|\.)?\b|\bremuneracao\b|\bjuros\b|\bcdi\b|\brentabilidade\b|\bcofrinho\b|\bcaixinha\b|proceeds|interest/, "Rendimentos"],
];

// A ordem importa: a primeira regra que combina vence.
const expenseRules = [
  [/\b(iof|tarifa|anuidade|encargos?|multa|juros|taxa|imposto|darf|ipva|iptu|detran|receita federal|licenciamento|das simples|das mei|simples nacional)\b|bank fee|\btax(es)?\b|late payment/, "Impostos e taxas"],
  [/\b(netflix|spotify|disney|hbo|max\.com|globoplay|prime video|amazon prime|primevideo|youtube|deezer|apple\.com|icloud|google (?:one|storage|play)|crunchyroll|paramount|openai|chatgpt|claude|anthropic|canva|adobe|microsoft|dropbox|github|playstation plus|game pass|tim music|kindle)\b|streaming|digital service|subscription|software|assinatura/, "Assinaturas"],
  [/\b(ifood|ifd|rappi|aiqfome|ze delivery|delivery much|mc ?donald'?s?|burger|subway|pizza\w*|lanch\w*|restaurante?s?|rest|padaria|panificadora|confeitaria|cafe\w*|cafeteria|churrascaria|hamburgueria|sushi|sorvete\w*|acai|bar|boteco|pastelaria|galeteria|cacau show|starbucks|outback)\b|eating out|food delivery|bakery/, "Alimentação"],
  [/\b(super ?mercados?|supermerc\w*|mercados?|mercearia|atacad\w*|assai|carrefour|zaffari|andreazza|stok ?center|bistek|angeloni|condor|big|nacional|sams? club|hortifrut\w*|fruteira|acougue|minimercado|pao de acucar|desco|via atacadista)\b(?! ?(?:livre|pago))|supermarket|grocer/, "Supermercado"],
  [/\b(uber|99 ?(?:app|pop|taxis?|tecnologia)|cabify|indrive|taxi|posto|ipiranga|shell|petrobras|combustive\w*|gasolina|estacionamento|estapar|sem parar|veloe|conectcar|pedagio|auto ?posto|onibus|metro|trensurb|visate|rodoviaria|oficina|mecanica|pneus?|borracharia|autopecas|localiza|movida)\b|gas station|fuel|ride-hailing|transport|parking|toll|automotive/, "Transporte"],
  [/\b(farmacias?|drogarias?|drogasil|droga ?raia|panvel|agafarma|pague menos|ultrafarma|hospital|clinica|laboratorio|medic\w*|odonto\w*|dentista|psicolog\w*|fisioterap\w*|unimed|hapvida|academia|smart ?fit|gympass|wellhub|totalpass|otica)\b|pharma|drugstore|health|hospital|doctor|dentist|\bgym\b|fitness|wellness/, "Saúde"],
  [/\b(energia|rge|cpfl|cemig|enel|copel|equatorial|celesc|light|corsan|sabesp|sanepar|samae|agua|saneamento|comgas|sulgas|ultragaz|liquigas|vivo|claro|tim|oi|telefonica|internet|telecom\w*|fibra|recarga)\b|electric|utilities|mobile|telephone/, "Contas da casa"],
  [/\b(aluguel|condominio|imobiliaria|imob|financiamento imob\w*|leroy|tok ?stok|cassol|quero ?quero|moveis|material de construcao|tumelero)\b|\brent\b|housing|mortgage|houseware/, "Moradia"],
  [/\b(faculdade|universidade|uniftec|ucs|ftec|escola|colegio|curso|cursos|udemy|alura|hotmart|coursera|livraria|matricula|mensalidade escolar)\b|education|school|course|bookstore|university/, "Educação"],
  [/\b(booking|airbnb|decolar|latam|gol linhas|azul linhas|hotel|pousada|hostel|cvc|123 ?milhas|passagens?)\b|travel|airline|airport|accom+odation|lodging/, "Viagens"],
  [/\b(cinema|cinemark|cinesystem|gnc cinemas|ingresso\w*|sympla|eventim|steam|playstation|xbox|nintendo|riot|epic games|teatro|show|parque|boliche)\b|leisure|entertainment|gaming|games|ticket/, "Lazer"],
  [/\b(mercado ?livre|mercadolivre|meli|amazon|shopee|shein|aliexpress|temu|magalu|magazine luiza|casas bahia|americanas|havan|renner|riachuelo|c&a|zara|centauro|netshoes|decathlon|kabum|pichau|terabyte|fast shop|lojas?|boticario|natura|sephora|petz|cobasi)\b|shopping|electronic|online|clothing|apparel/, "Compras"],
];

const surnames = /\b(claro|renner|natura|nacional|rico|bar|parque|zara|light|big|show|condor|vivo|oi)\b/g;
const isTransferText = (text) =>
  /\b(pix|ted|doc|tef|transf(?:erencia|erido|erida|\.)?)\b/.test(text);
const isApplication = (text) =>
  /\b(aplicacao|aplic|investimento|compra de (?:acoes|fii|tesouro|cdb))\b|\b(tesouro direto|corretora|rico invest|xp invest|clear corret|nuinvest|btg pactual)\b/.test(text);
const isRedemption = (text) => /\bresgate\b|\bresg\b|\bvencimento (?:de )?(?:cdb|rdb|lci|lca)\b/.test(text);
const isInvestmentHint = (hint) =>
  /\binvest|fixed income|mutual fund|variable income|renda fixa|renda variavel/.test(hint);

/**
 * Decide tipo e categoria pelo texto do extrato e pela pista do banco.
 * Volta "Outros" quando não há nenhuma pista confiável.
 */
export function classify({ description, counterpart, category: hintText, direction }) {
  const fullText = normalizeText(`${description ?? ""} ${counterpart ?? ""}`);
  // Em Pix e transferência o nome costuma ser de pessoa: "Ana Renner" não é a loja.
  const text = isTransferText(fullText) ? fullText.replace(surnames, " ") : fullText;
  const hint = normalizeText(hintText);
  const find = (rules) => rules.find(([pattern]) => pattern.test(text))?.[1]
    ?? rules.find(([pattern]) => hint && pattern.test(hint))?.[1];

  if (direction === "income") {
    // Rendimento com código de ativo é provento de FII; sem código é o dinheiro parado rendendo.
    if (/\brend/.test(text) && (ticker.test(text) || /\bfii\b/.test(text))) return ordinary("Proventos", "income");
    const textMatch = incomeRules.find(([pattern]) => pattern.test(text))?.[1];
    if (textMatch) return ordinary(textMatch, "income");
    // Resgate devolve dinheiro que já era seu: muda o saldo, mas não é receita.
    if (isRedemption(text) || (isInvestmentHint(hint) && !/proceeds|interest/.test(hint))) {
      return { category: "Transferência", type: "income", classification: "transfer" };
    }
    const category = find(incomeRules);
    if (category) return ordinary(category, "income");
    return ordinary(isTransferText(text) || /transfer/.test(hint) ? "Pix e transferências" : "Outros", "income");
  }

  // "Tesouro direto - taxa" é custo; a taxa vem antes da aplicação.
  if (!/\b(taxa|iof|tarifa)\b/.test(text) && (isApplication(text) || isInvestmentHint(hint))) {
    return ordinary("Investimentos", "investment");
  }
  const category = find(expenseRules);
  if (category) return ordinary(category, "expense");
  return ordinary(isTransferText(text) || /transfer/.test(hint) ? "Pix e transferências" : "Outros", "expense");
}

/** Reaproveita a categoria usada mais recentemente para o mesmo lugar ou pessoa. */
export function learnCategories(transactions) {
  const learned = new Map();
  const ordered = transactions
    .filter((item) => (
      !["Outros", "Pix e transferências"].includes(item.category) &&
      (item.classification ?? "ordinary") === "ordinary" && item.type !== "investment"
    ))
    .sort((first, second) => (first.date ?? "").localeCompare(second.date ?? ""));
  for (const item of ordered) {
    learned.set(`${item.type === "income" ? "income" : "purchase"}:${merchantKey(item)}`, item.category);
  }
  return learned;
}

export function classifyWithHistory(row, learned) {
  const known = learned.get(`${row.direction}:${merchantKey(row)}`);
  return known ? ordinary(known, row.direction === "income" ? "income" : "expense") : classify(row);
}

/** Junta por lugar o que ainda está em "Outros", com a melhor sugestão para cada grupo. */
export function groupUncategorized(transactions) {
  const learned = learnCategories(transactions);
  const groups = new Map();
  for (const item of transactions) {
    if (item.category !== "Outros" || item.type === "investment" || (item.classification ?? "ordinary") !== "ordinary") continue;
    const direction = item.type === "income" ? "income" : "purchase";
    const key = `${direction}:${merchantKey(item) || item.id}`;
    const group = groups.get(key) ?? { key, direction, name: item.counterpart || item.description, items: [], total: 0 };
    group.items.push(item);
    group.total += item.value;
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    const suggestion = classifyWithHistory({ ...group.items[0], category: "", direction: group.direction }, learned);
    return {
      ...group,
      ids: group.items.map((item) => item.id),
      total: Math.round(group.total * 100) / 100,
      suggestion: suggestion.classification === "transfer" ? "Resgate" : suggestion.category,
    };
  }).sort((first, second) => (
    Number(second.suggestion !== "Outros") - Number(first.suggestion !== "Outros") || second.total - first.total
  ));
}
