import { useMemo, useState } from "react";
import { getBudgetPlan, suggestBudgets } from "../lib/budgets";
import { formatMoney } from "../lib/finance";
import BudgetPlan from "./BudgetPlan";
import NumberInput from "./NumberInput";

/** Limites prontos pela média de gastos. A pessoa só confere, ajusta e salva. */
function BudgetSuggestions({ currentMonth, invested, investing, monthBudgets, onSave, transactions, year }) {
  const { income, isReduced, months, suggestions } = useMemo(
    () => suggestBudgets({ transactions, monthBudgets, currentMonth }), [currentMonth, monthBudgets, transactions],
  );
  const [isOpen, setIsOpen] = useState(false);
  const [limits, setLimits] = useState({});
  const [skipped, setSkipped] = useState([]);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const chosen = suggestions.filter((item) => !skipped.includes(item.category))
    .map((item) => ({ category: item.category, limitAmount: Number(limits[item.category] ?? item.limitAmount) }));
  const isValid = chosen.length > 0 && chosen.every((item) => item.limitAmount > 0);
  const source = months === 1 ? "no seu último mês completo" : `nos seus últimos ${months} meses completos`;

  if (suggestions.length === 0) return null;

  async function handleSave() {
    setError("");
    setIsSaving(true);
    const result = await onSave(chosen);
    setIsSaving(false);
    if (result) setError(result);
    else setIsOpen(false);
  }

  if (!isOpen) {
    return (
      <section className="review-banner budget-suggestions">
        <p><strong>Tenho limite sugerido para {suggestions.length} {suggestions.length === 1 ? "categoria" : "categorias"}.</strong> A conta usa o que você gastou {source}.</p>
        <button className="secondary-button" onClick={() => setIsOpen(true)} type="button">Ver sugestões</button>
      </section>
    );
  }

  return (
    <section className="panel budget-suggestions">
      <div className="panel-title-row">
        <div>
          <h2>Limites sugeridos</h2>
          <p>Com base {source}. {isReduced ? `Seus gastos passam da sua renda de ${formatMoney(income)}, então diminuí os limites para caber.` : income > 0 && `Sua renda costuma ser de ${formatMoney(income)}.`} Desmarque o que não quiser e ajuste os valores.</p>
        </div>
        <button className="text-button" onClick={() => setIsOpen(false)} type="button">Fechar</button>
      </div>
      {suggestions.map((item) => {
        const isOn = !skipped.includes(item.category);
        return (
          <div className="suggestion-row" key={item.category}>
            <label>
              <input
                checked={isOn} type="checkbox"
                onChange={() => setSkipped(isOn ? [...skipped, item.category] : skipped.filter((name) => name !== item.category))}
              />
              <span><strong>{item.category}</strong><small>Seu gasto normal: {formatMoney(item.average)}</small></span>
            </label>
            <div className="form-field">
              <NumberInput
                aria-label={`Limite de ${item.category}`} disabled={!isOn} min={0.01} prefix="R$"
                onChange={(value) => setLimits({ ...limits, [item.category]: value })} value={limits[item.category] ?? String(item.limitAmount)}
              />
            </div>
          </div>
        );
      })}
      <BudgetPlan investing={investing} year={year} plan={getBudgetPlan({ invested, transactions, limits: [...monthBudgets, ...chosen], currentMonth })} />
      {error && <p className="form-submit-error" role="alert">{error}</p>}
      <div className="form-actions">
        <span>Total: <strong>{formatMoney(chosen.reduce((total, item) => total + item.limitAmount, 0))}</strong> por mês</span>
        <button className="primary-button" disabled={!isValid || isSaving} onClick={handleSave} type="button">
          {isSaving ? "Salvando..." : `Criar ${chosen.length} ${chosen.length === 1 ? "limite" : "limites"}`}
        </button>
      </div>
    </section>
  );
}

export default BudgetSuggestions;
