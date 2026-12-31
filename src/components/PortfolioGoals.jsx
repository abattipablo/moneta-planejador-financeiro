import { useState } from "react";
import { allocationClasses, projectPortfolio } from "../lib/portfolioGoals";
import { formatMoney, formatPercent } from "../lib/portfolioFormat";
import { getMilestones, setMilestones, splitMilestones } from "../lib/portfolioMilestones";
import CollapsibleSection from "./CollapsibleSection";
import { PortfolioIcon } from "./PortfolioParts";

const amount = (fields, key) => fields.get(key) === "" ? null : Number(fields.get(key));

const formatLongMonth = (date) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(date);

/** Mês em que as premissas da projeção alcançam o patrimônio desejado, em até 50 anos. */
function estimateFinish(current, goals, target) {
  const limit = 600;
  for (let months = 1; months <= limit; months += 1) {
    if (projectPortfolio(current, goals.projectionMonthly, goals.projectionRate, months) < target) continue;
    const now = new Date();
    return formatLongMonth(new Date(now.getFullYear(), now.getMonth() + months, 1));
  }
  return "Mais de 50 anos";
}

function GoalPanel({ icon, title, current, currentLabel = "Atual", target, facts = [], doneIn, onRemove }) {
  const progress = doneIn ? 1 : current == null ? null : current / target;
  const rows = [
    [currentLabel, current == null ? "Indisponível" : formatMoney(current)],
    doneIn ? ["Concluída em", formatLongMonth(new Date(`${doneIn}-15T12:00:00`))] : ["Faltam", current == null ? "—" : formatMoney(Math.max(target - current, 0))],
    ...facts,
  ];
  return <article className={doneIn ? "panel goal-panel is-done" : "panel goal-panel"}>
    <div className="portfolio-panel-head"><h2><PortfolioIcon name={icon} />{title}</h2><strong>{progress == null ? "—" : formatPercent(progress)}</strong></div>
    <progress aria-label={title} max="1" value={Math.min(Math.max(progress ?? 0, 0), 1)} />
    <dl>
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={label === "Faltam" ? "savings-text" : undefined}>{value}</dd></div>)}
      <div className="is-target"><dt>Objetivo</dt><dd>{formatMoney(target)}</dd></div>
    </dl>
    {onRemove && <button aria-label={`Excluir a meta de ${formatMoney(target)}`} className="text-button goal-remove" onClick={onRemove} type="button">Excluir meta</button>}
  </article>;
}

/** Cria uma meta nova. Quando ela é batida, passa sozinha para as concluídas. */
function NewGoalForm({ goals, onSave }) {
  const [message, setMessage] = useState(null);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const kind = fields.get("kind");
    const target = Number(fields.get("target"));
    const targets = getMilestones(goals, kind);
    if (targets.includes(target)) {
      setMessage({ error: true, text: "Você já tem uma meta com esse valor." });
      return;
    }
    const error = await onSave(setMilestones(goals, kind, [...targets, target]));
    setMessage(error ? { error: true, text: error } : { text: "Meta criada." });
    if (!error) form.reset();
  }

  return <section className="panel">
    <h2>Nova meta</h2>
    <form className="goal-create" onSubmit={submit}>
      <label className="form-field">Tipo<select name="kind"><option value="wealth">Total de patrimônio</option><option value="income">Média mensal de proventos</option></select></label>
      <label className="form-field">Objetivo (R$)<input min="0.01" name="target" required step="0.01" type="number" /></label>
      <button className="primary-button" type="submit">Criar meta</button>
      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
    </form>
    <p className="portfolio-note">Dá para criar várias, como R$ 50 mil e depois R$ 100 mil. Quando uma é batida, ela vai para as concluídas e a próxima continua.</p>
  </section>;
}

export default function PortfolioGoals({ goals, onSave, summary, averageIncome, averageHistory, wealthHistory, monthlyDeposits, historyAvailable, today }) {
  const [message, setMessage] = useState(null);

  const [removeError, setRemoveError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const targets = Object.fromEntries(allocationClasses.flatMap(([key]) => {
      const value = amount(fields, key);
      return value == null ? [] : [[key, value]];
    }));
    const targetSum = Object.values(targets).reduce((total, value) => total + Math.round(value * 100), 0);
    if (Object.keys(targets).length && targetSum !== 10000) {
      setMessage({ error: true, text: "As participações ideais preenchidas precisam somar 100%." });
      return;
    }
    setIsSaving(true);
    const error = await onSave({
      ...goals,
      targets,
      deposit: amount(fields, "deposit"),
      projectionMonthly: amount(fields, "projectionMonthly"), projectionRate: amount(fields, "projectionRate"),
      projectionMonths: amount(fields, "projectionMonths"),
    });
    setIsSaving(false);
    setMessage(error ? { error: true, text: error } : { text: "Metas salvas na sua conta." });
  }

  async function removeGoal(kind, targets, target) {
    setRemoveError(await onSave(setMilestones(goals, kind, targets.filter((item) => item !== target))));
  }

  const hasPremises = [goals.projectionMonthly, goals.projectionRate].every(Number.isFinite);
  const wealth = summary.count ? summary.currentValue : 0;
  const kinds = [
    { kind: "wealth", icon: "wealth", title: summary.hasMissingValues ? "Total de patrimônio (valor estimado)" : "Total de patrimônio", current: wealth, history: wealthHistory },
    { kind: "income", icon: "dividends", title: "Média mensal de proventos", currentLabel: "Média mensal (12 meses)", current: historyAvailable ? averageIncome : null, history: averageHistory },
  ].map((item) => ({ ...item, targets: getMilestones(goals, item.kind) }));
  const toPanel = ({ kind, targets, ...item }, target) => ({ ...item, key: `${kind}-${target}`, target, onRemove: () => removeGoal(kind, targets, target) });
  const active = [];
  const done = [];
  for (const { history, ...item } of kinds) {
    const split = splitMilestones(item.targets, item.current == null ? [] : history, item.current ?? 0, today);
    done.push(...split.done.map(({ target, month }) => ({ ...toPanel(item, target), doneIn: month })));
    active.push(...split.active.map((target) => ({
      ...toPanel(item, target),
      facts: item.kind === "wealth" && hasPremises ? [["Aporte mensal", formatMoney(goals.projectionMonthly)], ["Conclusão estimada", estimateFinish(wealth, goals, target)]] : [],
    })));
  }
  if (goals.deposit > 0) active.push({ key: "deposit", icon: "operations", title: "Aportes deste mês", current: historyAvailable ? monthlyDeposits : null, target: goals.deposit });
  const canProject = summary.count > 0 && [goals.projectionMonthly, goals.projectionRate, goals.projectionMonths].every(Number.isFinite);
  const projected = canProject ? projectPortfolio(summary.currentValue, goals.projectionMonthly, goals.projectionRate, goals.projectionMonths) : null;

  return <>
    {active.length > 0 && <div className="goal-panels">{active.map(({ key, ...panel }) => <GoalPanel key={key} {...panel} />)}</div>}
    {removeError && <p className="data-error" role="alert">{removeError}</p>}
    <NewGoalForm goals={goals} onSave={onSave} />
    {done.length > 0 && <section className="goal-panels"><h2 className="goal-heading">Metas concluídas</h2>{done.map(({ key, ...panel }) => <GoalPanel key={key} {...panel} />)}</section>}
    {projected != null && <section className="panel portfolio-projection">
      <span>Projeção em {goals.projectionMonths} meses</span><strong>{formatMoney(projected)}</strong>
      <p>Com {formatMoney(goals.projectionMonthly)} por mês e {goals.projectionRate.toLocaleString("pt-BR")}% ao ano, sem descontar inflação ou impostos.{summary.hasMissingValues && " O saldo inicial é estimado."}</p>
    </section>}
    <CollapsibleSection description="Aporte do mês, alocação ideal e premissas da projeção. Ficam na sua conta." title="Outras metas e premissas">
      <form className="portfolio-goals-form" onSubmit={submit}>
        <fieldset className="portfolio-record-form">
          <legend>Aportes</legend>
          <label className="form-field">Meta mensal de aportes<input name="deposit" type="number" min="0.01" step="0.01" defaultValue={goals.deposit ?? ""} /></label>
        </fieldset>
        <fieldset className="portfolio-record-form">
          <legend>Alocação ideal por classe (%)</legend>
          {allocationClasses.map(([key, label]) => <label key={key} className="form-field">{label}<input name={key} type="number" min="0" max="100" step="0.01" defaultValue={goals.targets?.[key] ?? ""} /></label>)}
        </fieldset>
        <fieldset className="portfolio-record-form">
          <legend>Premissas da projeção</legend>
          <label className="form-field">Aporte mensal (R$)<input name="projectionMonthly" type="number" min="0" step="0.01" defaultValue={goals.projectionMonthly ?? ""} /></label>
          <label className="form-field">Retorno anual hipotético (%)<input name="projectionRate" type="number" min="-99" max="100" step="0.01" defaultValue={goals.projectionRate ?? ""} /></label>
          <label className="form-field">Prazo em meses<input name="projectionMonths" type="number" min="1" max="600" step="1" defaultValue={goals.projectionMonths ?? ""} /></label>
        </fieldset>
        <button type="submit" className="primary-button" disabled={isSaving}>{isSaving ? "Salvando..." : "Salvar metas"}</button>
        {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
      </form>
    </CollapsibleSection>
  </>;
}
