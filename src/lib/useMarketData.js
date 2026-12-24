import { useEffect, useMemo, useRef, useState } from "react";
import { estimateFixedIncome, getTreasuryTitle } from "./fixedIncomeValue";
import { supabase } from "./supabase";
import { adjustForSplits } from "./valuation";

const maxAge = 6 * 60 * 60 * 1000;
const batchSize = 10;
// As datas de pagamento vêm da brapi, que tem cota mensal: uma consulta por dia basta.
const payDatesAge = 24 * 60 * 60 * 1000;
const noAssets = {};
const outdatedMessage = "A função market-data publicada no Supabase é antiga. Publique de novo para trazer preços e proventos.";

export async function callMarketData(body) {
  const { data, error } = await supabase.functions.invoke("market-data", { body });
  if (!error && !data?.error) return data;
  let message = data?.error ?? error?.message;
  try {
    message = (await error.context.json()).error ?? message;
  } catch {
    // Sem corpo legível, fica a mensagem original.
  }
  throw new Error(message === "Ação inválida." ? outdatedMessage : message ?? "Não foi possível consultar o mercado.");
}

/** Um ativo com os proventos em valores por cota de hoje, já ajustados por desdobramento. */
export async function fetchAsset(ticker, type, startDate) {
  const data = await callMarketData({ action: "assets", assets: [{ ticker, type }], startDate });
  const asset = data.assets.find((item) => item.ticker === ticker && item.price > 0);
  if (!asset) throw new Error("Não encontrei esse código. Confira se ele está certo.");
  return { ...asset, dividends: adjustForSplits(asset.dividends, asset.splits) };
}

function readCache(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

/** Descreve o que precisa ser consultado. Muda quando entra um ativo novo ou uma compra mais antiga. */
function getRequest(investments, operations, fixedIncome) {
  const firstDates = new Map();
  for (const { investmentId, operationDate } of operations) {
    if (!firstDates.has(investmentId) || operationDate < firstDates.get(investmentId)) firstDates.set(investmentId, operationDate);
  }
  const assets = investments.filter((item) => firstDates.has(item.id)).map(({ ticker, type }) => ({ ticker, type }))
    .sort((first, second) => first.ticker.localeCompare(second.ticker));
  const pending = fixedIncome.filter((item) => item.currentAmount === null);
  const bonds = pending.flatMap((item) => {
    const title = getTreasuryTitle(item);
    return title ? [{ title, maturity: item.maturityDate, date: item.purchaseDate }] : [];
  });
  const rated = pending.filter((item) => item.category !== "Tesouro Direto" && ["CDI", "Selic", "IPCA"].includes(item.indexer));
  return {
    assets, bonds,
    startDate: [...firstDates.values()].sort()[0] ?? null,
    ratesStart: rated.map((item) => item.purchaseDate).sort()[0] ?? null,
  };
}

async function fetchMarket(request, previous) {
  const batches = [];
  for (let index = 0; index < request.assets.length; index += batchSize) batches.push(request.assets.slice(index, index + batchSize));
  const assets = { ...previous?.assets };
  const missing = [];
  const problems = [];
  const payDates = !(Date.now() - previous?.payDatesAt < payDatesAge && previous.startDate === request.startDate
    && request.assets.every(({ ticker }) => previous.assets?.[ticker]));
  // Cada parte pode falhar sozinha: o que respondeu é aproveitado e o resto fica com o valor anterior.
  const attempt = async (task) => {
    try {
      await task();
    } catch (error) {
      problems.push(error.message);
    }
  };
  let treasury = previous?.treasury ?? [];
  let rates = previous?.rates ?? {};
  await Promise.all([
    attempt(async () => {
      for (const batch of batches) {
        const data = await callMarketData({ action: "assets", assets: batch, startDate: request.startDate, payDates });
        for (const asset of data.assets) {
          const old = assets[asset.ticker];
          const next = asset.price === null ? { ...old, ...asset, months: old?.months ?? {} } : asset;
          assets[asset.ticker] = !payDates && old?.dividends?.some((item) => item.payDate) ? { ...next, dividends: old.dividends } : next;
        }
        missing.push(...data.errors);
      }
    }),
    request.bonds.length > 0 && attempt(async () => { treasury = (await callMarketData({ action: "treasury", bonds: request.bonds })).prices; }),
    request.ratesStart && attempt(async () => { rates = await callMarketData({ action: "rates", startDate: request.ratesStart }); }),
  ]);
  return {
    assets, treasury, rates, missing, error: problems[0] ?? null, startDate: request.startDate,
    payDatesAt: payDates && problems.length === 0 ? Date.now() : previous?.payDatesAt ?? 0,
  };
}

/** Mantém preços, histórico e proventos em dia, consultando no máximo a cada seis horas. */
export function useMarketData({ userId, isReady, investments, operations, fixedIncome, today, onPrices }) {
  const storageKey = `moneta-market:${userId}`;
  const [state, setState] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const attempted = useRef("");
  const request = getRequest(investments, operations, fixedIncome);
  const signature = JSON.stringify(request);
  const current = state?.userId === userId ? state : null;

  async function refresh() {
    if (request.assets.length === 0 && request.bonds.length === 0 && !request.ratesStart) return null;
    setIsLoading(true);
    const previous = current ?? readCache(storageKey);
    const result = await fetchMarket(request, previous);
    const next = { ...result, userId, signature, savedAt: result.error ? previous?.savedAt ?? 0 : Date.now() };
    setState(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Sem espaço no navegador, os dados valem só até fechar a página.
    }
    const prices = request.assets.flatMap(({ ticker }) => {
      const price = result.assets[ticker]?.price;
      return price > 0 && !result.missing.includes(ticker) ? [{ ticker, price }] : [];
    });
    const error = await onPrices(prices, request.assets.map((item) => item.ticker)) ?? result.error;
    setIsLoading(false);
    return error;
  }

  useEffect(() => {
    if (!userId || !isReady || attempted.current === `${userId}${signature}`) return;
    attempted.current = `${userId}${signature}`;
    const cached = readCache(storageKey);
    const isFresh = cached?.signature === signature && Date.now() - cached.savedAt < maxAge;
    // O estado muda depois da leitura do navegador, fora da renderização atual.
    Promise.resolve().then(() => {
      if (cached?.userId === userId) setState(cached);
      if (!isFresh) refresh();
    });
  });

  const valuedFixedIncome = useMemo(() => fixedIncome.map((item) => {
    if (item.currentAmount !== null) return item;
    const rates = { cdi: current?.rates?.cdi, ipca: current?.rates?.ipca, treasury: current?.treasury };
    const estimate = estimateFixedIncome(item, rates, today);
    return estimate === null ? item : { ...item, currentAmount: estimate, isEstimated: true };
  }), [current, fixedIncome, today]);

  return {
    assets: current?.assets ?? noAssets,
    error: current?.error ?? null,
    fixedIncome: valuedFixedIncome,
    isLoading,
    refresh,
  };
}
