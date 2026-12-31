import { useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog";
import BudgetPlan from "../components/BudgetPlan";
import BudgetReview from "../components/BudgetReview";
import BudgetSuggestions from "../components/BudgetSuggestions";
import PaybackPeople from "../components/PaybackPeople";
import NumberInput from "../components/NumberInput";
import { defaultInvesting, getBudgetPlan, getGeneralBudgets, getLimitHistory, getPlannedInvestment, projectBudget } from "../lib/budgets";
import { countsInBudget, expenseCategories, getOwnValue, getToday, sumType } from "../lib/finance";


const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function getCurrentMonth() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, "0");

  return `${today.getFullYear()}-${month}`;
}

function formatMonthLabel(month) {
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(new Date(`${month}-01T12:00:00`));
}

function Budgets({
  budgetMonth,
  budgets,
  categories,
  investingPlan,
  onAddBudgets,
  onDeleteBudget,
  onSaveInvesting,
  onSaveSharing,
  onUpdateBudget,
  sharing,
  transactions,
}) {
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonth());
  const [showForm, setShowForm] = useState(false);
  const [category, setCategory] = useState("");
  const [limitAmount, setLimitAmount] = useState("");
  const [editing, setEditing] = useState(null);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [budgetToDelete, setBudgetToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const today = getToday();
  const currentMonth = today.slice(0, 7);
  const isPast = selectedMonth < currentMonth;
  const monthBudgets = getGeneralBudgets({ budgets, month: selectedMonth, currentMonth, copiedMonth: budgetMonth });

  const expensesByCategory = transactions
    .filter(
      (transaction) =>
        transaction.type === "expense" && countsInBudget(transaction) && transaction.date.startsWith(selectedMonth),
    )
    .reduce(
      (totals, transaction) => ({
        ...totals,
        [transaction.category]:
          (totals[transaction.category] ?? 0) + getOwnValue(transaction),
      }),
      {},
    );

  const totalBudgeted = monthBudgets.reduce(
    (total, budget) => total + budget.limitAmount,
    0,
  );
  const totalSpent = monthBudgets.reduce(
    (total, budget) => total + (expensesByCategory[budget.category] ?? 0),
    0,
  );

  const isCurrentMonth = selectedMonth === currentMonth;
  const daysLeft = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate() - Number(today.slice(8)) + 1;
  const investing = investingPlan ?? defaultInvesting;
  const year = Number(selectedMonth.slice(0, 4));
  const invested = getPlannedInvestment(investing, year);
  const investedNow = isCurrentMonth ? sumType(transactions.filter((item) => item.date?.startsWith(currentMonth)), "investment") : null;
  const plan = getBudgetPlan({ invested, transactions, limits: monthBudgets, currentMonth });
  const outside = Object.entries(expensesByCategory)
    .reduce((total, [item, value]) => monthBudgets.some((budget) => budget.category === item) ? total : total + value, 0);

  function resetForm() {
    setCategory("");
    setLimitAmount("");
    setEditing(null);
    setFormError("");
    setIsSaving(false);
  }

  function closeForm() {
    setShowForm(false);
    resetForm();
  }

  function handleEditClick(budget) {
    setCategory(budget.category);
    setLimitAmount(String(budget.limitAmount));
    setEditing(budget);
    setFormError("");
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");
    setIsSaving(true);

    const budgetData = { category, limitAmount: Number(limitAmount) };
    const error = editing ? await onUpdateBudget(editing, budgetData) : await onAddBudgets([budgetData]);

    if (error) {
      setFormError(
        error.includes("budgets_user_category_month_key")
          ? "Já existe um limite para essa categoria."
          : error,
      );
      setIsSaving(false);
      return;
    }

    closeForm();
  }

  function handleDeleteClick(budget) {
    setBudgetToDelete(budget);
    setDeleteError("");
  }

  async function confirmDelete() {
    setIsDeleting(true);

    const error = await onDeleteBudget(budgetToDelete);

    if (error) {
      setDeleteError(error);
      setIsDeleting(false);
      return;
    }

    setBudgetToDelete(null);
    setIsDeleting(false);
  }

  return (
    <section className="budgets-page">
      <header className="page-header">
        <div>
          <h1>Orçamentos</h1>
          <p>Um orçamento só, que vale para todos os meses. Escolha o mês para ver os gastos.</p>
        </div>

        <div className="budget-header-actions">
          <label className="month-filter" htmlFor="budget-month">
            Mês
            <input
              id="budget-month"
              onChange={(event) => setSelectedMonth(event.target.value || currentMonth)}
              type="month"
              value={selectedMonth}
            />
          </label>
          {!showForm && !isPast && (
            <button className="primary-button" onClick={() => setShowForm(true)} type="button">
              + Novo limite
            </button>
          )}
        </div>
      </header>

      {showForm ? (
        <form className="budget-form panel" onSubmit={handleSubmit}>
          <div className="form-heading">
            <h2>{editing ? "Editar limite" : "Novo limite"}</h2>
            <p>O limite vale para todos os meses, até você mudar. Os meses que já passaram ficam como estavam.</p>
          </div>

          <label className="form-field" htmlFor="budget-category">
            Categoria *
            <select
              id="budget-category"
              onChange={(event) => setCategory(event.target.value)}
              required
              value={category}
            >
              <option disabled value="">Selecione uma categoria</option>
              {categories.filter((item) => expenseCategories.includes(item)).map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>

          <label className="form-field" htmlFor="budget-limit">
            Limite mensal *
            <NumberInput id="budget-limit" min={0.01} onChange={setLimitAmount} prefix="R$" required value={limitAmount} />
          </label>

          <div className="form-actions">
            {formError && <span className="form-submit-error">{formError}</span>}
            <button className="secondary-button" onClick={closeForm} type="button">
              Cancelar
            </button>
            <button className="primary-button" disabled={isSaving} type="submit">
              {isSaving ? "Salvando..." : "Salvar limite"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <section className="budget-totals" aria-label="Resumo dos orçamentos">
            <article>
              <span>Planejado</span>
              <strong>{currencyFormatter.format(totalBudgeted)}</strong>
            </article>
            <article>
              <span>Gasto</span>
              <strong className="expense-text">{currencyFormatter.format(totalSpent)}</strong>
            </article>
            <article>
              <span>Disponível</span>
              <strong className={totalBudgeted - totalSpent < 0 ? "expense-text" : "income-text"}>
                {currencyFormatter.format(totalBudgeted - totalSpent)}
              </strong>
            </article>
          </section>

          {isCurrentMonth && <BudgetReview budgets={budgets} currentMonth={selectedMonth} onUpdate={onUpdateBudget} plan={plan} transactions={transactions} />}

          <PaybackPeople onSave={onSaveSharing} sharing={sharing} today={today} transactions={transactions} />

          {!isPast && (
            <BudgetSuggestions
              currentMonth={currentMonth} invested={invested} investing={investing} monthBudgets={monthBudgets}
              onSave={onAddBudgets} transactions={transactions} year={year}
            />
          )}

          <section className="budget-list panel" aria-label="Lista de orçamentos">
            <div className="panel-title-row">
              <div>
                <h2>{isPast ? `Orçamento em ${formatMonthLabel(selectedMonth)}` : "Meu orçamento"}</h2>
                <p>{monthBudgets.length > 0 && outside > 0 ? `Fora dos limites, você gastou ${currencyFormatter.format(outside)} em outras categorias.` : `Gastos de ${formatMonthLabel(selectedMonth)}, calculados pelos seus lançamentos.`}{isPast && " Para mudar um limite, volte ao mês atual."}</p>
              </div>
              <span>{monthBudgets.length} {monthBudgets.length === 1 ? "limite" : "limites"}</span>
            </div>

            {!isPast && monthBudgets.length > 0 && <BudgetPlan done={investedNow} investing={investing} key={year} onSave={onSaveInvesting} plan={plan} year={year} />}

            {monthBudgets.length > 0 ? (
              <div className="budget-cards">
                {monthBudgets.map((budget) => {
                  const spent = expensesByCategory[budget.category] ?? 0;
                  const percentage = (spent / budget.limitAmount) * 100;
                  const isOverLimit = percentage > 100;
                  const isNearLimit = percentage >= 80 && !isOverLimit;
                  const projected = isCurrentMonth ? projectBudget({ category: budget.category, transactions, today }) : null;
                  const history = isCurrentMonth && isOverLimit ? getLimitHistory({ budgets, category: budget.category, transactions, currentMonth: selectedMonth }) : [];
                  const timesOver = history.filter((value) => value > budget.limitAmount).length;
                  const willExceed = !isOverLimit && projected > budget.limitAmount;

                  return (
                    <article className="budget-card" key={budget.id}>
                      <div className="budget-card-top">
                        <div>
                          <h3>{budget.category}</h3>
                          <p>
                            {currencyFormatter.format(spent)} de {currencyFormatter.format(budget.limitAmount)}
                          </p>
                        </div>
                        <strong className={isOverLimit ? "expense-text" : "savings-text"}>
                          {percentage.toFixed(0)}%
                        </strong>
                      </div>

                      <div className="budget-progress" aria-label={`${percentage.toFixed(0)}% do orçamento usado`}>
                        <span
                          className={isOverLimit ? "over-limit" : isNearLimit ? "near-limit" : ""}
                          style={{ width: `${Math.min(percentage, 100)}%` }}
                        />
                      </div>

                      {isCurrentMonth && !isOverLimit && (
                        <p className={willExceed ? "budget-pace is-warning" : "budget-pace"}>
                          {willExceed && <strong>Deve passar do limite. </strong>}
                          {projected !== null && `No seu ritmo, fecha o mês em ${currencyFormatter.format(projected)}. `}
                          {budget.limitAmount > spent && `Para não passar, gaste até ${currencyFormatter.format((budget.limitAmount - spent) / daysLeft)} por dia.`}
                        </p>
                      )}

                      {history.length > 0 && (
                        <p className="budget-pace">
                          {timesOver === 0
                            ? `Não tinha passado ${history.length === 1 ? "no mês anterior" : `nos últimos ${history.length} meses`}. Pode ser algo eventual.`
                            : `Antes deste mês, passou em ${timesOver} ${history.length === 1 ? "mês" : `dos últimos ${history.length} meses`}.`}
                        </p>
                      )}

                      <div className="budget-card-footer">
                        <span className={isOverLimit ? "expense-text" : "income-text"}>
                          {isOverLimit
                            ? `${currencyFormatter.format(spent - budget.limitAmount)} acima do limite`
                            : `${isNearLimit ? "Atenção: só " : ""}${currencyFormatter.format(budget.limitAmount - spent)} disponível`}
                        </span>
                        {!isPast && <div>
                          <button className="edit-button" onClick={() => handleEditClick(budget)} type="button">
                            Editar
                          </button>
                          <button className="delete-button" onClick={() => handleDeleteClick(budget)} type="button">
                            Excluir
                          </button>
                        </div>}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state">
                <p>Você ainda não criou nenhum limite.</p>
              </div>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        confirmLabel="Excluir limite"
        error={deleteError}
        isLoading={isDeleting}
        isOpen={Boolean(budgetToDelete)}
        message={`O limite de ${budgetToDelete?.category ?? ""} será removido deste mês em diante.`}
        onCancel={() => setBudgetToDelete(null)}
        onConfirm={confirmDelete}
        title="Excluir limite?"
      />
    </section>
  );
}

export default Budgets;
