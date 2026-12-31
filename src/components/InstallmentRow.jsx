import { useState } from "react";
import { formatMoney, formatMonth, roundMoney } from "../lib/finance";
import NumberInput from "./NumberInput";

/** Compra parcelada, com a opção de dizer que ela é de outra pessoa ou dividida. */
function InstallmentRow({ item, onSave }) {
  const current = item.own === item.amount ? "mine" : item.own === 0 ? "other" : "split";
  const [choice, setChoice] = useState(current);
  const [part, setPart] = useState(String(current === "split" ? item.own : roundMoney(item.amount / 2)));
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const own = Number(part);
  const isValid = own > 0 && own < item.amount;
  const hasChanged = choice === "split" && (current !== "split" || own !== item.own);

  async function save(value) {
    setIsSaving(true);
    const result = await onSave(value);
    setIsSaving(false);
    setError(result ?? "");
    if (result) setChoice(current);
  }

  function changeChoice(value) {
    setChoice(value);
    if (value !== "split") save(value === "mine" ? item.amount : 0);
  }

  return (
    <article className="recurring-row installment-row">
      <div>
        <strong>{item.name}</strong>
        <span>{item.cardName}</span>
      </div>
      <div>
        <strong>Parcela {item.number} de {item.count}</strong>
        <span>{item.number === item.count ? "Última parcela" : item.lastMonth ? `Termina em ${formatMonth(item.lastMonth)}` : `Faltam ${item.count - item.number} depois desta`}</span>
      </div>
      <div>
        <strong>{formatMoney(item.amount)}</strong>
        <span>{current === "split" ? `Sua parte: ${formatMoney(item.own)}` : "Valor da parcela"}</span>
      </div>
      <div>
        <strong>{formatMoney(item.total)}</strong>
        <span>Total da compra</span>
      </div>
      <div className="installment-owner">
        <label>
          Esta compra é
          <select disabled={isSaving} onChange={(event) => changeChoice(event.target.value)} value={choice}>
            <option value="mine">Minha</option>
            <option value="other">De outra pessoa</option>
            <option value="split">Dividida</option>
          </select>
        </label>
        {choice === "split" && (
          <>
            <label className="form-field">
              Minha parte por mês
              <NumberInput min={0.01} onChange={setPart} prefix="R$" value={part} />
            </label>
            {hasChanged && <button className="secondary-button" disabled={!isValid || isSaving} onClick={() => save(own)} type="button">{isSaving ? "Salvando..." : "Salvar"}</button>}
            {!isValid && <span className="expense-text">Use um valor menor que o da parcela.</span>}
          </>
        )}
        {error && <span className="form-submit-error" role="alert">{error}</span>}
      </div>
    </article>
  );
}

export default InstallmentRow;
