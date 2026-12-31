import { useEffect, useState } from "react";
import { callMarketData } from "./useMarketData";

const day = 86400000;
const batchSize = 10;

function readCache(name) {
  try {
    return JSON.parse(localStorage.getItem(name)) ?? {};
  } catch {
    return {};
  }
}

/**
 * Dados que quase não mudam, guardados neste aparelho por código de ativo.
 * `fetchMany` recebe os ativos que faltam e devolve um objeto por código. Quem não voltar é tentado de novo na próxima vez.
 */
function useTickerData({ name, maxAge, assets, fetchMany, isActive }) {
  const [items, setItems] = useState(() => readCache(name));
  const [done, setDone] = useState({ key: null, failed: false });
  const [now] = useState(() => Date.now());
  const missing = assets.filter(({ ticker }) => !(now - items[ticker]?.savedAt < maxAge));
  const key = missing.map((asset) => asset.ticker).join(",");
  const shouldLoad = isActive && key !== "" && done.key !== key;

  useEffect(() => {
    if (!shouldLoad) return undefined;
    let isMounted = true;
    fetchMany(missing).then((found) => {
      if (!isMounted) return;
      const next = { ...readCache(name) };
      for (const [ticker, value] of Object.entries(found)) next[ticker] = { ...value, savedAt: Date.now() };
      try {
        localStorage.setItem(name, JSON.stringify(next));
      } catch {
        // Sem espaço no navegador, os dados valem até fechar a página.
      }
      setItems(next);
      // O que sobrou sem resposta não é pedido de novo nesta visita.
      setDone({ key: missing.filter(({ ticker }) => !found[ticker]).map((asset) => asset.ticker).join(","), failed: false });
    }).catch(() => { if (isMounted) setDone({ key, failed: true }); });
    return () => { isMounted = false; };
    // A lista de ativos é refeita a cada renderização; `key` diz quando ela muda de verdade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, shouldLoad]);

  return { items, isLoading: shouldLoad, failed: done.failed && done.key === key, retry: () => setDone({ key: null, failed: false }) };
}

async function fetchProfiles(assets) {
  const found = {};
  for (let index = 0; index < assets.length; index += batchSize) {
    const batch = assets.slice(index, index + batchSize).map(({ ticker, type }) => ({ ticker, type }));
    const { profiles } = await callMarketData({ action: "profiles", assets: batch });
    for (const { ticker, sector, segment } of profiles) found[ticker] = { sector, segment };
  }
  return found;
}

async function fetchCompanies(assets) {
  const found = {};
  // Três por vez, para não sobrecarregar as fontes públicas.
  for (let index = 0; index < assets.length; index += 3) {
    await Promise.all(assets.slice(index, index + 3).map(async ({ ticker }) => {
      try {
        const { years, trailingProfit, equity } = await callMarketData({ action: "fundamentals", ticker });
        found[ticker] = { years: years.map(({ year, profit }) => ({ year, profit })), trailingProfit, equity };
      } catch {
        // Uma empresa sem resposta não derruba as outras.
      }
    }));
  }
  if (assets.length > 0 && Object.keys(found).length === 0) throw new Error("Nenhuma empresa respondeu.");
  return found;
}

const isListed = ({ type, totalQuantity }) => totalQuantity > 0 && (type === "Ações" || type === "Fundos imobiliários");

/** Setor e segmento das ações e segmento dos FIIs. */
export const useAssetProfiles = (positions, isActive) => useTickerData({
  name: "moneta-asset-profiles", maxAge: 30 * day, assets: positions.filter(isListed), fetchMany: fetchProfiles, isActive,
});

/** Lucros e patrimônio das empresas da carteira. */
export const useCompanies = (positions, isActive) => useTickerData({
  name: "moneta-asset-companies", maxAge: 7 * day, assets: positions.filter((item) => item.totalQuantity > 0 && item.type === "Ações"),
  fetchMany: fetchCompanies, isActive,
});
