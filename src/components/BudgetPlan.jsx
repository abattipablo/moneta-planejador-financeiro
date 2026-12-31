import { formatMoney } from "../lib/finance";

/** Para onde vai a renda de um mês comum: limites, investimentos e o que sobra. */
function BudgetPlan({ plan }) {
  if (!(plan.income > 0)) return null;
  const { income, invested, left, limits } = plan;
  return (
    <div className="budget-plan">
      <dl>
        <div><dt>Renda normal</dt><dd>{formatMoney(income)}</dd></div>
        <div><dt>Limites de gasto</dt><dd>{formatMoney(limits)}</dd></div>
        <div><dt>Investimentos</dt><dd>{formatMoney(invested)}</dd></div>
        <div><dt>{left < 0 ? "Falta" : "Sobra"}</dt><dd className={left < 0 ? "expense-text" : "income-text"}>{formatMoney(Math.abs(left))}</dd></div>
      </dl>
      <p>{left < 0 ? "Os limites e os investimentos juntos passam da sua renda normal. " : "A sobra cobre o que não tem limite. "}Renda e investimentos são o normal dos seus últimos meses completos. Investir não conta como gasto.</p>
    </div>
  );
}

export default BudgetPlan;
