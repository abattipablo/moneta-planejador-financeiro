import { useState } from "react";
import { reviewBudgets } from "../lib/budgets";
import { formatMoney, formatMonth, shiftMonth } from "../lib/finance";

const storageKey = "moneta-budget-review";

// Categorias em que a pessoa preferiu manter o limite, com o mês em que o app pode perguntar de novo.
function readPaused() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? {};
  } catch {
    return {};
  }
}

/** Limites que não combinam com os últimos meses. Um mês fora do comum não aparece aqui. */
function BudgetReview({ budgets, currentMonth, onUpdate, plan, transactions }) {
  const [paused, setPaused] = useState(readPaused);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState(null);
  const reviews = reviewBudgets({ budgets, transactions, currentMonth }).filter((item) => !(paused[item.budget.category] > currentMonth));
  if (reviews.length === 0) return null;

  async function change({ budget, limitAmount }) {
    setError("");
    setSavingId(budget.id);
    const result = await onUpdate(budget, { category: budget.category, limitAmount });
    setSavingId(null);
    if (result) setError(result);
  }

  function keep({ budget }) {
    const next = { ...paused, [budget.category]: shiftMonth(currentMonth, 3) };
    setPaused(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Sem espaço no navegador, a escolha vale só até recarregar.
    }
  }

  return (
    <section className="panel budget-review">
      <h2>Vale rever {reviews.length === 1 ? "um limite" : `${reviews.length} limites`}</h2>
      {reviews.map((item) => {
        const { budget, limitAmount, months, over, typical } = item;
        const isRaise = limitAmount > budget.limitAmount;
        const missing = isRaise && plan.income > 0 ? limitAmount - budget.limitAmount - plan.left : 0;
        return (
          <article key={budget.id}>
            <div>
              <h3>{budget.category}</h3>
              <p>
                {isRaise
                  ? `Passou do limite de ${formatMoney(budget.limitAmount)} em ${over} dos últimos ${months} meses. O normal tem sido ${formatMoney(typical)}, então não parece algo eventual.`
                  : `Nos últimos ${months} meses, o gasto nunca chegou a 70% do limite de ${formatMoney(budget.limitAmount)}. Dá para liberar ${formatMoney(budget.limitAmount - limitAmount)} por mês.`}
              </p>
              {missing > 0 && <p className="budget-pace is-warning"><strong>Não cabe na sua renda normal. </strong>Faltariam {formatMoney(missing)} por mês. Diminua outro limite ou tente gastar menos aqui.</p>}
            </div>
            <div className="budget-review-actions">
              <button className="primary-button" disabled={savingId !== null} onClick={() => change(item)} type="button">
                {savingId === budget.id ? "Salvando..." : `${isRaise ? "Aumentar" : "Diminuir"} para ${formatMoney(limitAmount)}`}
              </button>
              <button className="secondary-button" disabled={savingId !== null} onClick={() => keep(item)} type="button">Manter como está</button>
            </div>
          </article>
        );
      })}
      {error && <p className="form-submit-error" role="alert">{error}</p>}
      <p className="budget-pace">O limite novo vale a partir de {formatMonth(currentMonth)}. Se mantiver, o app só pergunta de novo daqui a 3 meses.</p>
    </section>
  );
}

export default BudgetReview;
