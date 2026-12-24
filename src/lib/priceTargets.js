/** Nome de cada método que pode gerar um preço salvo. */
export const targetSources = {
  cashflow: "Fluxo de caixa", gordon: "Preço justo de FII", yield: "Preço teto por rendimento",
  graham: "Graham", bazin: "Bazin", manual: "Digitado por você",
};
const maxTargets = 100;

/** Lê os preços guardados no perfil da conta, ignorando o que não for válido. */
export function readPriceTargets(metadata) {
  const saved = metadata?.price_targets;
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  return Object.fromEntries(Object.entries(saved).flatMap(([ticker, item]) => {
    const price = Number(item?.price);
    return price > 0 && Number.isFinite(price)
      ? [[ticker, { price, source: Object.hasOwn(targetSources, item.source) ? item.source : "manual", date: item.date ?? null }]] : [];
  }));
}

/** Devolve a lista com o ativo gravado; `target` nulo remove. */
export function changePriceTarget(targets, ticker, target) {
  const next = { ...targets };
  delete next[ticker];
  if (!target) return next;
  if (Object.keys(next).length >= maxTargets) throw new Error(`Você já tem ${maxTargets} preços salvos. Remova algum antes de salvar outro.`);
  return { ...next, [ticker]: target };
}
