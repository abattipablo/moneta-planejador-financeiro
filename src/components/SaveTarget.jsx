import { useState } from "react";
import { formatDate, formatMoney } from "../lib/finance";
import { targetSources } from "../lib/priceTargets";

/** Botões para guardar o preço calculado no código buscado. */
function SaveTarget({ options, priceTargets, ticker }) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const saved = priceTargets.items[ticker];
  const valid = options.filter((item) => item.price >= 0.01);
  if (valid.length === 0) return null;
  if (!ticker) return <p className="save-target">Busque pelo código para poder salvar este preço no ativo.</p>;

  async function handleSave({ price, source }) {
    setIsSaving(true);
    setError((await priceTargets.save(ticker, price, source)) ?? "");
    setIsSaving(false);
  }

  return (
    <div className="save-target">
      {valid.map((item) => (
        <button className="primary-button" disabled={isSaving} key={item.source} onClick={() => handleSave(item)} type="button">
          {isSaving ? "Salvando..." : `Salvar ${formatMoney(item.price)} em ${ticker}${valid.length > 1 ? ` (${targetSources[item.source]})` : ""}`}
        </button>
      ))}
      {error ? <small className="expense-text" role="alert">{error}</small>
        : saved && <small role="status">Preço-alvo salvo em {ticker}: {formatMoney(saved.price)} · {targetSources[saved.source]}{saved.date && ` · ${formatDate(saved.date)}`}</small>}
    </div>
  );
}

export default SaveTarget;
