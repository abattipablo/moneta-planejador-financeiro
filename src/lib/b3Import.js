import { addDays, normalizeText, roundMoney } from "./finance.js";

const roundQuantity = (value) => Number(value.toFixed(8));
const brazilianUnits = new Set(["ALUP11", "BPAC11", "BRBI11", "ENGI11", "IGTI11", "KLBN11", "PPLA11", "RNEW11", "SANB11", "SAPR11", "TAEE11"]);
const commonEtfs = /^(BOVA|BOVV|BOVB|IVVB|SPXI|SMAL|SMAC|DIVO|HASH|NASD|XINA|EURP|GOLD|ACWI|WRLD|FIXA|IMAB|IRFM|B5P2|LFTS|LFTB|PIBB|BRAX|ECOO|FIND|MATB|ISUS|GOVE|NDIV|QBTC|BITH|ETHE|USTK|TECK|SPXB|SPYI|UTLL|TRIG|NSDV|AUVP|DEBB|IB5M|XFIX|GPUS)11$/;

export function readDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(value ?? "").trim());
  if (!match) return null;
  const [, day, month, year] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}

export function readNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value ?? "").replace(/[^\d.,-]/g, "");
  if (!/\d/.test(text)) return null;
  const number = Number(text.includes(",") ? text.replaceAll(".", "").replace(",", ".") : text);
  return Number.isFinite(number) ? number : null;
}

// Fundos que só trocaram de código, mantendo a mesma quantidade de cotas.
const renamedTickers = new Map([["RVBI11", "PSEC11"]]);

/** "PETR4F" é o mesmo papel negociado no mercado fracionário. */
export function readTicker(value) {
  const match = /^([A-Z0-9]{4}\d{1,2})F?$/.exec(String(value ?? "").trim().toUpperCase().split(/\s/)[0]);
  return renamedTickers.get(match?.[1]) ?? match?.[1] ?? null;
}

/** Finais 1, 2 e 12 são o direito de comprar cotas novas, não cotas que a pessoa já tem. */
export function isSubscriptionRight(ticker) {
  return /^[A-Z0-9]{4}(?:1|2|12)$/.test(ticker ?? "");
}

export function guessType(ticker, text = "") {
  const name = normalizeText(text);
  if (/3[2-59]$/.test(ticker)) return "Outros";
  if (!/11$/.test(ticker)) return "Ações";
  if (brazilianUnits.has(ticker)) return "Ações";
  if (commonEtfs.test(ticker) || /\betf\b|indice/.test(name)) return "ETFs";
  return "Fundos imobiliários";
}

function findTable(rows) {
  for (let index = 0; index < Math.min(rows.length, 30); index += 1) {
    const header = rows[index].map(normalizeText);
    const has = (...names) => names.every((name) => header.includes(name));
    const kind = has("data do negocio", "codigo de negociacao") ? "trades"
      : has("periodo (inicial)", "quantidade (compra)", "codigo de negociacao") ? "summary"
      : has("entrada/saida", "movimentacao", "produto") ? "movements"
        : has("produto", "codigo de negociacao", "quantidade") && !has("natureza") ? "positions"
          : has("produto", "indexador", "vencimento") ? "fixed" : null;
    if (!kind) continue;
    const records = rows.slice(index + 1).map((row) => (...names) => {
      for (const name of names) {
        const column = header.indexOf(name);
        if (column >= 0 && row[column] !== null && row[column] !== "" && row[column] !== "-") return row[column];
      }
      return null;
    });
    return { kind, records };
  }
  return null;
}

function readFixedIncome(get, sheetName, today) {
  const product = String(get("produto") ?? "").trim();
  // As linhas de total não têm vencimento nem quantidade.
  const maturityDate = readDate(get("vencimento"));
  const currentAmount = readNumber(get("valor liquido", "valor atualizado curva", "valor atualizado mtm", "valor atualizado", "valor bruto"));
  if (!product || !(currentAmount >= 0) || !(readNumber(get("quantidade")) > 0)) return null;

  const name = normalizeText(product);
  const isTreasury = /^tesouro/.test(name) || normalizeText(sheetName).includes("tesouro");
  const indexText = `${normalizeText(get("indexador"))} ${isTreasury ? name : ""}`;
  const issuedAt = readDate(get("data de emissao"));
  const invested = readNumber(get("valor aplicado"));
  return {
    name: product.slice(0, 120),
    category: isTreasury ? "Tesouro Direto"
      : /^cdb/.test(name) ? "CDB" : /^lc[ia]\b/.test(name) ? "LCI/LCA" : /^deb/.test(name) ? "Debênture" : "Outro",
    issuer: isTreasury ? "Tesouro Nacional" : String(get("emissor", "instituicao") ?? "Não informado").trim(),
    indexer: /selic/.test(indexText) ? "Selic" : /ipca/.test(indexText) ? "IPCA"
      : /\b(cdi|di)\b/.test(indexText) ? "CDI" : /pre/.test(indexText) ? "Prefixado" : "Outro",
    amountInvested: invested > 0 ? roundMoney(invested) : null,
    currentAmount: roundMoney(currentAmount),
    purchaseDate: issuedAt && issuedAt <= today ? issuedAt : today,
    maturityDate,
  };
}

/** Lê as abas dos arquivos Negociação, Movimentação e Posição da Área do Investidor. */
export function readB3Sheets(sheets, today) {
  const result = { trades: [], summary: [], payments: [], positions: [], fixedIncome: [], events: [], skipped: 0, names: new Map(), kinds: new Set() };
  const setName = (ticker, product) => {
    const name = String(product ?? "").split(/\s+-\s+/).slice(1).join(" - ").trim();
    if (ticker && name) result.names.set(ticker, name.slice(0, 120));
  };

  for (const { sheet, data } of sheets) {
    const table = findTable(data);
    if (!table) continue;
    result.kinds.add(table.kind);
    for (const get of table.records) {
      if (table.kind === "trades") {
        const date = readDate(get("data do negocio"));
        if (!date) continue;
        const market = normalizeText(get("mercado"));
        const ticker = readTicker(get("codigo de negociacao"));
        const side = normalizeText(get("tipo de movimentacao"));
        const quantity = readNumber(get("quantidade"));
        const price = readNumber(get("preco"));
        const allowed = !market || /vista|fracion|renda fixa/.test(market);
        if (!allowed || !ticker || isSubscriptionRight(ticker) || !/^(compra|venda)/.test(side) || !(quantity > 0) || !(price > 0)) {
          result.skipped += 1;
          continue;
        }
        result.trades.push({ ticker, date, operationType: side.startsWith("compra") ? "buy" : "sell", quantity, price, type: guessType(ticker, market === "renda fixa" ? "etf" : "") });
      } else if (table.kind === "summary") {
        // O resumo junta várias ordens: traz o período e o preço médio, sem o dia de cada uma.
        const ticker = readTicker(get("codigo de negociacao"));
        const start = readDate(get("periodo (inicial)"));
        if (!ticker || !start) {
          result.skipped += 1;
          continue;
        }
        const end = readDate(get("periodo (final)")) ?? start;
        for (const [operationType, side] of [["buy", "compra"], ["sell", "venda"]]) {
          const quantity = readNumber(get(`quantidade (${side})`));
          const price = readNumber(get(`preco medio (${side})`));
          const isRepeated = result.summary.some((row) => row.ticker === ticker && row.operationType === operationType &&
            row.start === start && row.end === end && row.quantity === quantity && row.price === price);
          if (quantity > 0 && price > 0 && !isRepeated) result.summary.push({ ticker, type: guessType(ticker), operationType, start, end, quantity, price });
        }
      } else if (table.kind === "movements") {
        const date = readDate(get("data"));
        const kind = normalizeText(get("movimentacao"));
        const product = String(get("produto") ?? "").trim();
        const ticker = readTicker(product);
        setName(ticker, product);
        if (!date || !ticker || /cancelad|excluid|transferido/.test(kind)) continue;
        const amount = readNumber(get("valor da operacao"));
        const isCredit = normalizeText(get("entrada/saida")).startsWith("cred");
        if (/^(dividendo|juros sobre capital|rendimento)/.test(kind)) {
          if (isCredit && amount > 0) result.payments.push({ assetLabel: ticker, paymentDate: date, status: "received", amount: roundMoney(amount) });
        } else if (/^(desdobro|bonificacao|grupamento|incorporacao|cisao|fracao|amortizacao)/.test(kind)) {
          result.events.push({ ticker, date, kind: String(get("movimentacao")).trim() });
        }
      } else if (table.kind === "positions") {
        const product = String(get("produto") ?? "").trim();
        const ticker = readTicker(get("codigo de negociacao"));
        const quantity = readNumber(get("quantidade"));
        if (!ticker || isSubscriptionRight(ticker) || !(quantity > 0)) continue;
        setName(ticker, product);
        const tab = normalizeText(sheet);
        const type = /etf/.test(tab) ? "ETFs" : /bdr/.test(tab) ? "Outros" : /fundo/.test(tab) ? "Fundos imobiliários"
          : /acoes/.test(tab) ? "Ações" : guessType(ticker, product);
        result.positions.push({ ticker, quantity, type, price: readNumber(get("preco de fechamento")) });
      } else {
        const item = readFixedIncome(get, sheet, today);
        if (item) result.fixedIncome.push(item);
      }
    }
  }
  return result;
}

const daysApart = (first, second) => Math.abs(Date.parse(first) - Date.parse(second)) / 86400000;
const fixedKey = (item) => [item.name, item.issuer, item.maturityDate ?? ""].map(normalizeText).join("|");

/** Compara os arquivos com a carteira e separa o que é novo do que precisa de uma resposta. */
export function planB3Import(file, { investments, investmentOperations, fixedIncomeInvestments, payments }, today) {
  const byId = new Map(investments.map((item) => [item.id, item]));
  const byTicker = new Map(investments.map((item) => [item.ticker, item]));
  let existing = investmentOperations.map((item) => ({
    id: item.id, ticker: byId.get(item.investmentId)?.ticker, date: item.operationDate,
    operationType: item.operationType, quantity: item.quantity,
    unitPrice: item.unitPrice,
  })).filter((item) => item.ticker);

  // Uma ordem costuma ser executada em pedaços. Junta por dia, com o preço médio.
  const days = new Map();
  for (const trade of file.trades) {
    const key = `${trade.ticker}|${trade.date}|${trade.operationType}`;
    const day = days.get(key) ?? { ...trade, quantity: 0, total: 0 };
    day.quantity = roundQuantity(day.quantity + trade.quantity);
    day.total += trade.quantity * trade.price;
    days.set(key, day);
  }

  const positions = new Map();
  for (const position of file.positions) {
    const current = positions.get(position.ticker);
    positions.set(position.ticker, current
      ? {
        ...current,
        quantity: roundQuantity(current.quantity + position.quantity),
        // Em duas corretoras, só há preço médio se as duas informarem.
        averagePrice: current.averagePrice && position.averagePrice
          ? (current.averagePrice * current.quantity + position.averagePrice * position.quantity) / (current.quantity + position.quantity)
          : null,
      }
      : { ...position });
  }

  // Se a quantidade já bate com a de hoje, a carteira foi montada de outro jeito (um total digitado,
  // por exemplo). Trazer as compras de novo dobraria a posição.
  const signed = (item) => (item.operationType === "buy" ? item.quantity : -item.quantity);
  const reconciled = new Set([...positions].filter(([ticker, position]) => {
    const sum = (items) => roundQuantity(items.filter((item) => item.ticker === ticker).reduce((total, item) => total + signed(item), 0));
    return sum(existing) === position.quantity && sum(file.trades) !== 0;
  }).map(([ticker]) => ticker));

  // Tira da lista as operações do Moneta que são a mesma do arquivo.
  function takeMatches(list, day) {
    const matches = (item) => item.ticker === day.ticker && item.operationType === day.operationType;
    const sameDay = list.filter((item) => matches(item) && item.date === day.date);
    const sameDayQuantity = roundQuantity(sameDay.reduce((sum, item) => sum + item.quantity, 0));
    // Aceita alguns dias de diferença: quem digita à mão às vezes usa a data da liquidação.
    const found = sameDayQuantity >= day.quantity ? sameDay
      : list.filter((item) => matches(item) && item.quantity === day.quantity && daysApart(item.date, day.date) <= 5).slice(0, 1);
    for (const item of found) list.splice(list.indexOf(item), 1);
    return found.length > 0;
  }
  const byDate = (first, second) => first.date.localeCompare(second.date) || first.operationType.localeCompare(second.operationType);

  const summary = file.summary?.length > 0 && file.trades.length === 0 ? file.summary : [];
  // Dentro do período do resumo, a compra fica no meio e a venda no fim.
  const fromSummary = (row, quantity = row.quantity, total = quantity * row.price) => ({
    ticker: row.ticker, type: row.type, operationType: row.operationType, quantity, total,
    date: row.operationType === "buy" ? addDays(row.start, Math.floor(daysApart(row.start, row.end) / 2)) : row.end,
    isEstimated: row.start !== row.end,
  });
  /** O que o resumo mostra e o Moneta não tem, fora a abertura. */
  function getSummaryGaps(ticker, own, opening) {
    const gaps = [];
    for (const row of summary.filter((item) => item.ticker === ticker)) {
      const inPeriod = own.filter((item) => item.operationType === row.operationType && item.date >= row.start && item.date <= row.end);
      const sum = (items) => roundQuantity(items.reduce((total, item) => total + item.quantity, 0));
      // A abertura já está na data certa.
      if (inPeriod.includes(opening) && sum(inPeriod) >= row.quantity) return [];
      const covered = inPeriod.filter((item) => item !== opening);
      const quantity = roundQuantity(row.quantity - sum(covered));
      if (quantity <= 0) continue;
      const spent = row.quantity * row.price - covered.reduce((total, item) => total + item.quantity * item.unitPrice, 0);
      gaps.push(fromSummary(row, quantity, spent > 0 ? spent : quantity * row.price));
    }
    return gaps.sort(byDate);
  }

  // Cotas que entraram só com o preço médio ganham as compras reais, sem mudar a quantidade.
  const operations = [];
  const rewrites = [];
  for (const ticker of file.kinds?.has("bank") ? [] : new Set(existing.map((item) => item.ticker))) {
    const own = existing.filter((item) => item.ticker === ticker).sort(byDate);
    const opening = own[0];
    const left = [...own];
    const real = (summary.length > 0 ? getSummaryGaps(ticker, own, opening) : [...days.values()]
      .filter((day) => day.ticker === ticker).sort(byDate).filter((day) => !takeMatches(left, day)))
      .filter((day) => day.date <= opening.date);
    if (real.length === 0 || opening.operationType !== "buy" || !left.includes(opening)) continue;
    let balance = 0;
    const isValid = real.every((day) => (balance = roundQuantity(balance + signed(day))) >= 0);
    if (!isValid || balance === 0 || balance > opening.quantity) continue;
    const rest = roundQuantity(opening.quantity - balance);
    const spent = real.reduce((total, day) => total + (day.operationType === "buy" ? day.total : -day.total), 0);
    const restPrice = rest > 0 ? (opening.quantity * opening.unitPrice - spent) / rest : 0;
    const remaining = rest > 0 ? {
      ...opening, quantity: rest, unitPrice: Number((restPrice > 0 ? restPrice : opening.unitPrice).toFixed(8)),
      date: addDays(real[0].date, -1),
    } : null;
    rewrites.push({ id: opening.id, ticker, quantity: opening.quantity, count: real.length, remaining, isEstimated: real.some((day) => day.isEstimated) });
    existing = existing.flatMap((item) => (item !== opening ? [item] : remaining ? [remaining] : []));
    for (const { total, ...day } of real) {
      days.delete(`${ticker}|${day.date}|${day.operationType}`);
      operations.push({
        ...describe(ticker, day.type), date: day.date, operationType: day.operationType,
        quantity: day.quantity, unitPrice: Number((total / day.quantity).toFixed(8)),
      });
    }
  }

  // Ativo que já saiu da carteira entra pelo resumo só quando as compras e vendas se fecham.
  const leftOut = [];
  for (const ticker of new Set(summary.map((row) => row.ticker))) {
    if (byTicker.has(ticker)) continue;
    const rows = summary.filter((row) => row.ticker === ticker).map((row) => fromSummary(row)).sort(byDate);
    let balance = 0;
    const isValid = rows.every((row) => (balance = roundQuantity(balance + signed(row))) >= 0);
    if (!isValid || balance !== 0) {
      leftOut.push(ticker);
      continue;
    }
    for (const { total, ...row } of rows) {
      operations.push({
        ...describe(ticker, row.type), date: row.date, operationType: row.operationType,
        quantity: row.quantity, unitPrice: Number((total / row.quantity).toFixed(8)),
      });
    }
  }

  const pool = [...existing];
  let repeated = 0;
  for (const { total, ...day } of [...days.values()].sort(byDate)) {
    if (reconciled.has(day.ticker) || takeMatches(pool, day)) {
      repeated += 1;
      continue;
    }
    operations.push({
      ...describe(day.ticker, day.type), date: day.date, operationType: day.operationType,
      quantity: day.quantity, unitPrice: Number((total / day.quantity).toFixed(8)),
    });
  }

  function describe(ticker, type) {
    const known = byTicker.get(ticker);
    const position = positions.get(ticker);
    return {
      ticker, name: known?.name ?? file.names.get(ticker) ?? ticker,
      type: known?.type ?? position?.type ?? type, currentPrice: position?.price ?? null, isNew: !known,
    };
  }

  // Cotas que existem hoje, ou já foram vendidas, sem a compra correspondente nos arquivos.
  const openings = [];
  const surplus = [];
  const tickers = new Set([...operations.map((item) => item.ticker), ...positions.keys()]);
  for (const ticker of tickers) {
    const history = [...existing, ...operations].filter((item) => item.ticker === ticker)
      .sort((first, second) => first.date.localeCompare(second.date) || first.operationType.localeCompare(second.operationType));
    let balance = 0;
    let lowest = 0;
    for (const item of history) {
      balance = roundQuantity(balance + signed(item));
      lowest = Math.min(lowest, balance);
    }
    const position = positions.get(ticker);
    const quantity = roundQuantity(Math.max(-lowest, position ? position.quantity - balance : 0));
    if (quantity > 0) {
      const first = history[0]?.date;
      openings.push({
        ...describe(ticker, position?.type ?? operations.find((item) => item.ticker === ticker)?.type),
        quantity, date: first ? addDays(first, -1) : today, isRequired: lowest < 0, history,
        averagePrice: position?.averagePrice ? Number(position.averagePrice.toFixed(8)) : null,
        hadEvent: file.events.some((event) => event.ticker === ticker),
      });
    } else if (position && balance > position.quantity) {
      surplus.push({ ticker, current: balance, expected: position.quantity });
    }
  }

  // Dois pagamentos iguais no mesmo dia podem ser reais (duas corretoras), então conta as repetições.
  const paymentKey = (item) => `${item.assetLabel}|${item.paymentDate}|${Math.round(item.amount * 100)}`;
  const known = new Map();
  for (const payment of payments ?? []) {
    if (payment.status === "received") known.set(paymentKey(payment), (known.get(paymentKey(payment)) ?? 0) + 1);
  }
  const newPayments = file.payments.filter((payment) => {
    const count = known.get(paymentKey(payment)) ?? 0;
    if (count > 0) known.set(paymentKey(payment), count - 1);
    return count === 0;
  });

  const bonds = new Map();
  for (const item of file.fixedIncome) {
    const current = bonds.get(fixedKey(item));
    bonds.set(fixedKey(item), current ? {
      ...current,
      amountInvested: current.amountInvested === null || item.amountInvested === null
        ? null : roundMoney(current.amountInvested + item.amountInvested),
      currentAmount: roundMoney(current.currentAmount + item.currentAmount),
      purchaseDate: current.purchaseDate < item.purchaseDate ? current.purchaseDate : item.purchaseDate,
    } : item);
  }
  const savedBonds = new Map(fixedIncomeInvestments.map((item) => [fixedKey(item), item]));
  const fixedIncome = [...bonds].map(([key, item]) => ({
    ...item, key, existingId: savedBonds.get(key)?.id ?? null,
  })).filter((item) => {
    const saved = savedBonds.get(item.key);
    return !saved || saved.currentAmount !== item.currentAmount ||
      (item.isBank && item.amountInvested !== null && item.amountInvested !== saved.amountInvested);
  });

  // O que está no Moneta e não veio: candidato a vínculo com um título novo ou sinal de resgate.
  const missingBonds = fixedIncomeInvestments.filter((item) => !bonds.has(fixedKey(item)));
  const suggestions = new Set();
  for (const item of fixedIncome.filter((bond) => !bond.existingId && bond.maturityDate)) {
    const same = missingBonds.filter((saved) => (
      !suggestions.has(saved.id) && saved.maturityDate === item.maturityDate && saved.category === item.category
    ));
    if (same.length !== 1) continue;
    item.suggestedId = same[0].id;
    suggestions.add(same[0].id);
  }
  // Alguns bancos chamam ETF de ação. Só sugere trocar quando o código não é de ação nem de unit.
  const typeChanges = [...positions].flatMap(([ticker, position]) => {
    const known = byTicker.get(ticker);
    return known?.type === "Ações" && /11$/.test(ticker) && !brazilianUnits.has(ticker) && position.type !== "Ações"
      ? [{ id: known.id, ticker, name: known.name, type: position.type }] : [];
  });
  // Criptomoeda nunca vem do banco nem da B3, então a ausência dela não é sinal de venda.
  const missingAssets = [...new Set(existing.map((item) => item.ticker))].filter((ticker) => (
    byTicker.get(ticker)?.type !== "Criptomoedas" &&
    !positions.has(ticker) &&
    roundQuantity(existing.filter((item) => item.ticker === ticker).reduce((total, item) => total + signed(item), 0)) > 0
  ));

  return { operations, openings, surplus, payments: newPayments, fixedIncome, repeated, missingBonds, missingAssets, typeChanges, rewrites, leftOut };
}

/** Preço das cotas que faltam para a posição inteira fechar com o preço médio que a corretora mostra. */
function getOpeningPrice({ history, quantity }, average) {
  if (!(average > 0)) return 0;
  const averageWith = (price) => {
    let balance = quantity;
    let cost = quantity * price;
    for (const item of history) {
      if (item.operationType === "buy") {
        balance += item.quantity;
        cost += item.quantity * item.unitPrice;
      } else {
        cost -= (cost / balance) * item.quantity;
        balance = roundQuantity(balance - item.quantity);
        if (balance <= 0) return null;
      }
    }
    return cost / balance;
  };
  // O preço médio cresce em linha reta com o preço procurado, então dois pontos bastam.
  const base = averageWith(0);
  // Se tudo já foi vendido, não há posição para comparar: o valor digitado é o das próprias cotas.
  if (base === null) return average;
  const price = Number(((average - base) / (averageWith(1) - base)).toFixed(8));
  return price > 0 ? price : 0;
}

/** Junta as respostas da conferência. Papel com venda descoberta só entra se o preço médio for informado. */
export function resolveB3Import(plan, { prices, types, bonds }) {
  const openings = plan.openings.map(({ history, ...item }) => {
    const average = Number(prices[item.ticker] ?? item.averagePrice ?? 0);
    return { ...item, average, unitPrice: getOpeningPrice({ ...item, history }, average) };
  });
  const blocked = new Set(openings.filter((item) => item.isRequired && !(item.unitPrice > 0)).map((item) => item.ticker));
  const operations = [
    ...openings.filter((item) => item.unitPrice > 0).map((item) => ({ ...item, operationType: "buy" })),
    ...plan.operations.filter((item) => !blocked.has(item.ticker)),
  ].map((item) => ({ ...item, type: types[item.ticker] ?? item.type }));
  const fixedIncome = plan.fixedIncome.map((item) => {
    const target = bonds[item.key]?.target ?? item.suggestedId ?? "new";
    const purchaseDate = bonds[item.key]?.purchaseDate || item.purchaseDate;
    return {
      ...item,
      target,
      // Ao vincular, o título guardado assume nome e emissor do extrato para ser reconhecido na próxima vez.
      isLinked: !item.existingId && !["new", "skip"].includes(target),
      existingId: item.existingId ?? (["new", "skip"].includes(target) ? null : target),
      amountInvested: Number(bonds[item.key]?.amountInvested ?? item.amountInvested ?? 0),
      purchaseDate: item.maturityDate && item.maturityDate < purchaseDate ? item.maturityDate : purchaseDate,
    };
  }).filter((item) => item.target !== "skip" && (item.existingId || item.amountInvested > 0));
  const typeChanges = plan.typeChanges
    .map((item) => ({ ...item, type: types[item.ticker] ?? item.type }))
    .filter((item) => item.type !== "Ações");
  const unpricedAssets = openings.filter((item) => !(item.unitPrice > 0) && !blocked.has(item.ticker)).map((item) => item.ticker);
  return { operations, fixedIncome, blocked: [...blocked], typeChanges, unpricedAssets, openings, rewrites: plan.rewrites.filter((item) => !blocked.has(item.ticker)) };
}
