import { getToday } from "./finance";
import { isSnapshotValid } from "./snapshotRules";
import { supabase } from "./supabase";
import { callMarketData, fetchAsset } from "./useMarketData";

const historyYears = 4;

async function getLocalKey(ticker) {
  const { data } = await supabase.auth.getSession();
  return `moneta-snapshot:${data.session?.user.id}:${ticker}`;
}

/** Lê da tabela; se ela não responder, usa a cópia deste navegador. */
async function readSnapshot(ticker) {
  const { data, error } = await supabase.from("asset_snapshots").select("data").eq("ticker", ticker);
  if (!error) return data[0]?.data ?? null;
  try {
    return JSON.parse(localStorage.getItem(await getLocalKey(ticker)));
  } catch {
    return null;
  }
}

async function writeSnapshot(ticker, snapshot) {
  const { error } = await supabase.from("asset_snapshots")
    .upsert({ ticker, data: snapshot, updated_at: snapshot.savedAt }, { onConflict: "user_id,ticker" });
  if (!error) return;
  try {
    localStorage.setItem(await getLocalKey(ticker), JSON.stringify(snapshot));
  } catch {
    // Sem espaço para salvar, a próxima busca só consulta de novo.
  }
}

/**
 * Preço, proventos e, se pedido, os números da empresa. O preço é sempre conferido;
 * o resto só é buscado de novo quando a cópia salva não serve mais ou com `force`.
 */
export async function loadAsset(ticker, type, { force = false, withCompany = false } = {}) {
  const saved = await readSnapshot(ticker);
  let asset = null;
  let savedAt = null;
  if (saved && !force) {
    let price = saved.asset.price;
    let isOffline = false;
    try {
      price = (await fetchAsset(ticker, type, getToday())).price;
    } catch {
      isOffline = true;
    }
    if (isOffline || isSnapshotValid(saved, price, Date.now())) {
      asset = { ...saved.asset, price };
      savedAt = saved.savedAt;
      if (!withCompany || saved.company) return { asset, company: saved.company ?? null, savedAt, isOffline };
    }
  }

  const [freshAsset, freshCompany] = await Promise.all([
    asset ?? fetchAsset(ticker, type, `${Number(getToday().slice(0, 4)) - historyYears}-01-01`),
    withCompany ? callMarketData({ action: "fundamentals", ticker }) : null,
  ]);
  const snapshot = {
    savedAt: savedAt ?? new Date().toISOString(),
    asset: {
      ticker, name: freshAsset.name, price: asset ? saved.asset.price : freshAsset.price,
      dividends: freshAsset.dividends.map(({ comDate, amount }) => ({ comDate, amount })),
    },
    company: freshCompany,
  };
  await writeSnapshot(ticker, snapshot);
  return { asset: freshAsset, company: freshCompany, savedAt, isOffline: false };
}

/** Diz de onde vieram os dados mostrados. */
export function describeSource({ isOffline, savedAt }) {
  if (!savedAt) return "Dados atualizados agora.";
  const date = new Date(savedAt).toLocaleDateString("pt-BR");
  return isOffline ? `Não consegui conferir o preço agora. Mostrando os dados salvos em ${date}.` : `Preço de agora e demais dados salvos em ${date}.`;
}
