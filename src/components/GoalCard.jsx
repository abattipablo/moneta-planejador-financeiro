import { useState } from "react";
import { formatDate, formatMoney, formatMonth, roundMoney } from "../lib/finance";
import { projectGoal } from "../lib/goalPlans";
import { formatMonths } from "../lib/tools";
import GrowthChart from "./GrowthChart";

const niceCeil = (value) => {
  const size = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  return Math.ceil(value / size) * size;
};

/** Uma meta com o progresso e a simulação de quando ela chega. */
function GoalCard({ goal, onDelete, onEdit, onSavePlan, today }) {
  const missing = Math.max(goal.targetAmount - goal.savedAmount, 0);
  const percentage = goal.savedAmount / goal.targetAmount * 100;
  const { needed } = projectGoal({ goal, monthly: 0, today });
  const initialMonthly = goal.monthly || needed || 0;
  const [typed, setTyped] = useState(null);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const monthly = typed ?? initialMonthly;
  // O fim da barra não muda enquanto a pessoa arrasta.
  const highest = niceCeil(Math.max(initialMonthly * 2, missing / 12, 100));
  const step = highest <= 1000 ? 10 : highest <= 10000 ? 50 : 500;
  const plan = projectGoal({ goal, monthly, today });
  const hasChanged = roundMoney(monthly) !== roundMoney(goal.monthly);

  async function handleSave() {
    setIsSaving(true);
    const result = await onSavePlan(goal.id, { sources: goal.sourceKeys, rate: goal.rate, monthly: roundMoney(monthly) });
    setIsSaving(false);
    setError(result ?? "");
    if (!result) setTyped(null);
  }

  return (
    <article className="goal-card">
      <div className="goal-card-header">
        <div>
          <span>{plan.isDone ? "Meta concluída" : goal.deadline ? `Prazo: ${formatDate(goal.deadline)}` : "Sem prazo definido"}</span>
          <h3>{goal.name}</h3>
        </div>
        <strong>{Math.floor(Math.min(percentage, 100))}%</strong>
      </div>

      <div aria-label={`${percentage.toFixed(0)}% da meta alcançada`} className="goal-progress" role="img">
        <span className={plan.isDone ? "completed" : ""} style={{ width: `${Math.min(percentage, 100)}%` }} />
      </div>

      <div className="goal-values">
        <span>Guardado <strong>{formatMoney(goal.savedAmount)}</strong></span>
        <span>Meta <strong>{formatMoney(goal.targetAmount)}</strong></span>
      </div>
      {goal.sources.length > 0 && (
        <p className="goal-hint">
          O valor guardado acompanha <strong>{goal.sources.slice(0, 3).map((item) => item.label).join(", ")}</strong>
          {goal.sources.length > 3 && ` e mais ${goal.sources.length - 3}`}.
        </p>
      )}
      {goal.isSourceMissing && <p className="expense-text goal-hint" role="alert">Um dos lugares ligados a esta meta não existe mais. Toque em Editar e confira onde está o dinheiro.</p>}

      {!plan.isDone && (
        <div className="goal-plan">
          <label htmlFor={`goal-monthly-${goal.id}`}>
            <span>Guardando por mês</span>
            <strong>{formatMoney(monthly)}</strong>
          </label>
          <input
            id={`goal-monthly-${goal.id}`} max={highest} min="0" onChange={(event) => setTyped(Number(event.target.value))}
            step={step} type="range" value={Math.min(monthly, highest)}
          />
          <p aria-live="polite" className="goal-arrival">
            {plan.months === null
              ? "Arraste para ver quando você chega lá."
              : <>Você chega em <strong>{formatMonth(plan.arrival)}</strong>, daqui a {formatMonths(plan.months)}.</>}
          </p>
          {plan.isOnTime === true && <p className="income-text">Dá tempo de cumprir o prazo.</p>}
          {plan.isOnTime === false && (
            <p className="expense-text">
              Passa do prazo. Para chegar a tempo, guarde {formatMoney(plan.needed)} por mês.{" "}
              <button className="text-button" onClick={() => setTyped(plan.needed)} type="button">Usar esse valor</button>
            </p>
          )}
          {plan.points.length > 0 && <GrowthChart describe={(item) => `Em ${formatMonths(item.month)}`} key={plan.months} target={goal.targetAmount} unit="month" years={plan.points} />}
        </div>
      )}

      {error && <p className="form-submit-error" role="alert">{error}</p>}
      <div className="goal-actions">
        {!plan.isDone && hasChanged && (
          <button className="secondary-button" disabled={isSaving} onClick={handleSave} type="button">{isSaving ? "Salvando..." : "Salvar este plano"}</button>
        )}
        <button className="edit-button" onClick={onEdit} type="button">Editar</button>
        <button className="delete-button" onClick={onDelete} type="button">Excluir</button>
      </div>
    </article>
  );
}

export default GoalCard;
