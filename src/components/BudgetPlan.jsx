import { useState } from "react";
import { getPlannedInvestment } from "../lib/budgets";
import { formatMoney } from "../lib/finance";
import NumberInput from "./NumberInput";

function InvestingForm({ investing, onClose, onSave, year }) {
  const [amount, setAmount] = useState(String(getPlannedInvestment(investing, year)));
  const [raise, setRaise] = useState(String(investing.raise));
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setIsSaving(true);
    const result = await onSave({ amount: Number(amount || 0), raise: Number(raise || 0), year });
    setIsSaving(false);
    if (result) setError(result);
    else onClose();
  }

  return (
    <form className="budget-investing" onSubmit={handleSubmit}>
      <label className="form-field" htmlFor="investing-amount">Investir por mês em {year}<NumberInput id="investing-amount" min={0} onChange={setAmount} prefix="R$" required value={amount} /></label>
      <label className="form-field" htmlFor="investing-raise">Aumento todo ano<NumberInput id="investing-raise" min={0} onChange={setRaise} suffix="%" value={raise} /></label>
      <div>
        <button className="primary-button" disabled={isSaving} type="submit">{isSaving ? "Salvando..." : "Salvar"}</button>
        <button className="secondary-button" onClick={onClose} type="button">Cancelar</button>
      </div>
      {error && <p className="form-submit-error" role="alert">{error}</p>}
    </form>
  );
}

/** Para onde vai a renda de um mês comum: limites, investimentos e o que sobra. Sem `onSave`, só mostra. */
function BudgetPlan({ done = null, investing, onSave, plan, year }) {
  const [isEditing, setIsEditing] = useState(false);
  if (!(plan.income > 0)) return null;
  const { income, invested, left, limits } = plan;
  return (
    <div className="budget-plan">
      <dl>
        <div><dt>Renda normal</dt><dd>{formatMoney(income)}</dd></div>
        <div><dt>Limites de gasto</dt><dd>{formatMoney(limits)}</dd></div>
        <div>
          <dt>Investimentos{onSave && !isEditing && <> · <button className="text-button" onClick={() => setIsEditing(true)} type="button">Mudar</button></>}</dt>
          <dd>{formatMoney(invested)}</dd>
        </div>
        <div><dt>{left < 0 ? "Falta" : "Sobra"}</dt><dd className={left < 0 ? "expense-text" : "income-text"}>{formatMoney(Math.abs(left))}</dd></div>
      </dl>
      {isEditing && <InvestingForm investing={investing} onClose={() => setIsEditing(false)} onSave={onSave} year={year} />}
      {done !== null && invested > 0 && (
        <p>{done >= invested ? <><strong>Investimento do mês feito.</strong> Foram {formatMoney(done)}.</> : <>Neste mês, você investiu {formatMoney(done)}. <strong>Faltam {formatMoney(invested - done)}.</strong></>}</p>
      )}
      <p>
        {left < 0 ? "Os limites e os investimentos juntos passam da sua renda normal. " : "A sobra cobre o que não tem limite. "}
        {investing.raise > 0 && invested > 0 && `Em ${year + 1}, o investimento sobe ${investing.raise.toLocaleString("pt-BR")}%, para ${formatMoney(getPlannedInvestment(investing, year + 1))}.`}
      </p>
    </div>
  );
}

export default BudgetPlan;
