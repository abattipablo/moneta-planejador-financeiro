import { useMemo, useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog";
import GoalCard from "../components/GoalCard";
import NumberInput from "../components/NumberInput";
import { formatMoney, getMonthlyExpense, getToday, normalizeText } from "../lib/finance";
import { isSourceTaken, listGoalSources, resolveGoal, sumSources } from "../lib/goalPlans";

function Goals({
  accounts, fixedIncome, goals: savedGoals, onAddGoal, onDeleteGoal, onSavePlan, onUpdateGoal, plans, portfolio, transactions,
}) {
  const today = getToday();
  const sources = useMemo(
    () => listGoalSources({ accounts, fixedIncome, portfolio, today, transactions }), [accounts, fixedIncome, portfolio, today, transactions],
  );
  const goals = savedGoals.map((goal) => resolveGoal(goal, plans[goal.id], sources));
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [savedAmount, setSavedAmount] = useState("");
  const [deadline, setDeadline] = useState("");
  const [chosen, setChosen] = useState([]);
  const [monthly, setMonthly] = useState("");
  const [rate, setRate] = useState("");
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [goalToDelete, setGoalToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const totalTarget = goals.reduce((total, goal) => total + goal.targetAmount, 0);
  const totalSaved = goals.reduce((total, goal) => total + goal.savedAmount, 0);

  const chosenSources = sources.filter((item) => chosen.includes(item.key));
  const otherGoals = goals.filter((goal) => goal.id !== editingId);
  const monthlyExpense = getMonthlyExpense(transactions);
  const hasReserve = goals.some((goal) => /reserva|emergencia/.test(normalizeText(goal.name)));

  function startReserve() {
    setName("Reserva de emergência");
    setTargetAmount(String(Math.ceil(monthlyExpense * 6 / 100) * 100));
    setShowForm(true);
  }

  function resetForm() {
    setChosen([]);
    setMonthly("");
    setRate("");
    setEditingId(null);
    setName("");
    setTargetAmount("");
    setSavedAmount("");
    setDeadline("");
    setFormError("");
    setIsSaving(false);
  }

  function closeForm() {
    setShowForm(false);
    resetForm();
  }

  function handleEditClick(goal) {
    setEditingId(goal.id);
    setName(goal.name);
    setTargetAmount(String(goal.targetAmount));
    setSavedAmount(String(goal.savedAmount));
    setDeadline(goal.deadline ?? "");
    setChosen(goal.sources.map((item) => item.key));
    setMonthly(goal.monthly ? String(goal.monthly) : "");
    setRate(goal.rate ? String(goal.rate) : "");
    setFormError("");
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");
    setIsSaving(true);

    const goalData = {
      name: name.trim(),
      targetAmount: Number(targetAmount),
      savedAmount: chosenSources.length > 0 ? sumSources(chosenSources) : Number(savedAmount || 0),
      deadline: deadline || null,
      plan: { sources: chosenSources.map((item) => item.key), monthly: Number(monthly || 0), rate: Number(rate || 0) },
    };
    const error = editingId
      ? await onUpdateGoal({ id: editingId, ...goalData })
      : await onAddGoal(goalData);

    if (error) {
      setFormError(error);
      setIsSaving(false);
      return;
    }

    closeForm();
  }

  async function confirmDelete() {
    setIsDeleting(true);

    const error = await onDeleteGoal(goalToDelete.id);

    if (error) {
      setDeleteError(error);
      setIsDeleting(false);
      return;
    }

    setGoalToDelete(null);
    setIsDeleting(false);
  }

  return (
    <section className="goals-page">
      <header className="page-header">
        <div>
          <h1>Metas</h1>
          <p>Veja quando você chega lá guardando um valor por mês.</p>
        </div>

        {!showForm && (
          <button className="primary-button" onClick={() => setShowForm(true)} type="button">
            + Nova meta
          </button>
        )}
      </header>

      {showForm ? (
        <form className="goal-form panel" onSubmit={handleSubmit}>
          <div className="form-heading">
            <h2>{editingId ? "Editar meta" : "Nova meta"}</h2>
            <p>Informe quanto você pretende alcançar e quanto já conseguiu guardar.</p>
          </div>

          <label className="form-field form-field-wide" htmlFor="goal-name">
            Nome da meta *
            <input
              id="goal-name"
              maxLength="80"
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Reserva de emergência"
              required
              type="text"
              value={name}
            />
          </label>

          <label className="form-field" htmlFor="goal-target">
            Valor da meta *
            <NumberInput id="goal-target" min={0.01} onChange={setTargetAmount} prefix="R$" required value={targetAmount} />
          </label>

          {sources.length > 0 && (
            <fieldset className="goal-sources">
              <legend>Onde está o dinheiro</legend>
              <p>Marque todos os lugares desta meta. Cada um só pode estar em uma meta.</p>
              <div>
                {["Contas", "Investimentos"].filter((group) => sources.some((item) => item.group === group)).map((group) => (
                  <section aria-label={group} key={group}>
                    <h3>{group}</h3>
                    {sources.filter((item) => item.group === group).map((item) => {
                      const isOn = chosen.includes(item.key);
                      const owner = otherGoals.find((goal) => isSourceTaken(item.key, goal.sourceKeys));
                      const isIncluded = !isOn && !owner && isSourceTaken(item.key, chosen);
                      const note = owner ? `Já está em ${owner.name}` : isIncluded ? (item.key === "portfolio" ? "Desmarque os itens abaixo para usar" : "Já conta em Toda a carteira") : "";
                      return (
                        <label key={item.key}>
                          <input
                            checked={isOn} disabled={Boolean(owner) || isIncluded} type="checkbox"
                            onChange={() => setChosen(isOn ? chosen.filter((key) => key !== item.key) : [...chosen, item.key])}
                          />
                          <span>{item.label}{note && <small>{note}</small>}</span>
                          <b>{formatMoney(item.value)}</b>
                        </label>
                      );
                    })}
                  </section>
                ))}
              </div>
            </fieldset>
          )}

          {chosenSources.length > 0 ? (
            <p className="form-field goal-source-note">Já guardado<span><strong>{formatMoney(sumSources(chosenSources))}</strong> em {chosenSources.length} {chosenSources.length === 1 ? "lugar" : "lugares"}. Muda sozinho com o saldo.</span></p>
          ) : (
            <label className="form-field" htmlFor="goal-saved">
              Valor já guardado
              <NumberInput id="goal-saved" min={0} onChange={setSavedAmount} prefix="R$" value={savedAmount} />
            </label>
          )}

          <label className="form-field" htmlFor="goal-month">
            Quanto vai guardar por mês
            <NumberInput id="goal-month" min={0} onChange={setMonthly} prefix="R$" value={monthly} />
          </label>

          <label className="form-field" htmlFor="goal-rate">
            Rendimento ao ano
            <NumberInput id="goal-rate" min={0} onChange={setRate} placeholder="0 se fica parado" suffix="%" value={rate} />
          </label>

          <label className="form-field" htmlFor="goal-deadline">
            Prazo
            <input
              id="goal-deadline"
              onChange={(event) => setDeadline(event.target.value)}
              type="date"
              value={deadline}
            />
          </label>

          <div className="form-actions">
            {formError && <span className="form-submit-error">{formError}</span>}
            <button className="secondary-button" onClick={closeForm} type="button">
              Cancelar
            </button>
            <button className="primary-button" disabled={isSaving} type="submit">
              {isSaving ? "Salvando..." : "Salvar meta"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <section className="goal-totals" aria-label="Resumo das metas">
            <article>
              <span>Total das metas</span>
              <strong>{formatMoney(totalTarget)}</strong>
            </article>
            <article>
              <span>Já guardado</span>
              <strong className="income-text">{formatMoney(totalSaved)}</strong>
            </article>
            <article>
              <span>Falta alcançar</span>
              <strong>{formatMoney(Math.max(totalTarget - totalSaved, 0))}</strong>
            </article>
          </section>

          {!hasReserve && monthlyExpense > 0 && (
            <section className="review-banner goal-reserve">
              <p><strong>Falta a reserva de emergência.</strong> Você gasta perto de {formatMoney(monthlyExpense)} por mês. Seis meses de proteção dão {formatMoney(monthlyExpense * 6)}.</p>
              <button className="secondary-button" onClick={startReserve} type="button">Criar essa meta</button>
            </section>
          )}

          <section className="goal-list panel" aria-label="Lista de metas">
            <div className="panel-title-row">
              <div>
                <h2>Suas metas</h2>
                <p>Acompanhe o progresso de cada objetivo.</p>
              </div>
              <span>{goals.length} {goals.length === 1 ? "meta" : "metas"}</span>
            </div>

            {goals.length > 0 ? (
              <div className="goal-cards">
                {goals.map((goal) => (
                  <GoalCard
                    goal={goal} key={goal.id} onEdit={() => handleEditClick(goal)} onSavePlan={onSavePlan} today={today}
                    onDelete={() => {
                      setGoalToDelete(goal);
                      setDeleteError("");
                    }}
                  />
                ))}
              </div>
            ) : (
              <p className="empty-message">Nenhuma meta cadastrada ainda.</p>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        confirmLabel="Excluir meta"
        error={deleteError}
        isLoading={isDeleting}
        isOpen={Boolean(goalToDelete)}
        message={`A meta "${goalToDelete?.name ?? ""}" será removida.`}
        onCancel={() => setGoalToDelete(null)}
        onConfirm={confirmDelete}
        title="Excluir meta?"
      />
    </section>
  );
}

export default Goals;
