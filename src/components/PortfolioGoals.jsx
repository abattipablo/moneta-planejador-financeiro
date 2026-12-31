import { useState } from "react";
import { allocationClasses, projectPortfolio } from "../lib/portfolioGoals";
import { formatMoney, formatPercent } from "../lib/portfolioFormat";
import CollapsibleSection from "./CollapsibleSection";
import { PortfolioIcon } from "./PortfolioParts";

const amount = (fields, key) => fields.get(key) === "" ? null : Number(fields.get(key));

/** Mês em que as premissas da projeção alcançam o patrimônio desejado, em até 50 anos. */
function estimateFinish(current, goals) {
  const limit = 600;
  const reaches = (months) => projectPortfolio(current, goals.projectionMonthly, goals.projectionRate, months) >= goals.wealth;
  for (let months = 1; months <= limit; months += 1) {
    if (!reaches(months)) continue;
    const now = new Date();
    return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(now.getFullYear(), now.getMonth() + months, 1));
  }
  return "Mais de 50 anos";
}

function GoalPanel({ icon, title, current, target, finish }) {
  const progress = current == null ? null : current / target;
  return <article className="panel goal-panel">
    <div className="portfolio-panel-head"><h2><PortfolioIcon name={icon} />{title}</h2><strong>{progress == null ? "—" : formatPercent(progress)}</strong></div>
    <progress aria-label={title} max={target} value={Math.min(Math.max(current ?? 0, 0), target)} />
    <dl>
      <div><dt>Atual</dt><dd>{current == null ? "Indisponível" : formatMoney(current)}</dd></div>
      <div><dt>Faltam</dt><dd className="savings-text">{current == null ? "—" : formatMoney(Math.max(target - current, 0))}</dd></div>
      {finish && <div><dt>Conclusão estimada</dt><dd>{finish}</dd></div>}
      <div className="is-target"><dt>Objetivo</dt><dd>{formatMoney(target)}</dd></div>
    </dl>
  </article>;
}

export default function PortfolioGoals({ goals, onSave, summary, monthlyIncome, monthlyDeposits, historyAvailable }) {
  const [message, setMessage] = useState(null);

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
      wealth: amount(fields, "wealth"), income: amount(fields, "income"), deposit: amount(fields, "deposit"),
      projectionMonthly: amount(fields, "projectionMonthly"), projectionRate: amount(fields, "projectionRate"),
      projectionMonths: amount(fields, "projectionMonths"),
    });
    setIsSaving(false);
    setMessage(error ? { error: true, text: error } : { text: "Metas salvas na sua conta." });
  }

  const hasPremises = [goals.projectionMonthly, goals.projectionRate].every(Number.isFinite);
  const wealth = summary.count ? summary.currentValue : 0;
  const panels = [
    { icon: "wealth", title: summary.hasMissingValues ? "Meta de patrimônio (valor estimado)" : "Meta de patrimônio", current: wealth, target: goals.wealth, finish: hasPremises && goals.wealth > wealth ? estimateFinish(wealth, goals) : null },
    { icon: "dividends", title: "Meta de proventos do mês", current: historyAvailable ? monthlyIncome : null, target: goals.income },
    { icon: "operations", title: "Meta de aportes do mês", current: historyAvailable ? monthlyDeposits : null, target: goals.deposit },
  ].filter((panel) => panel.target > 0);
  const canProject = summary.count > 0 && [goals.projectionMonthly, goals.projectionRate, goals.projectionMonths].every(Number.isFinite);
  const projected = canProject ? projectPortfolio(summary.currentValue, goals.projectionMonthly, goals.projectionRate, goals.projectionMonths) : null;

  return <>
    {panels.length === 0 && <section className="panel"><h2>Nenhuma meta criada</h2><p>Preencha abaixo quanto você quer juntar, receber por mês ou aportar por mês.</p></section>}
    {panels.length > 0 && <div className="goal-panels">{panels.map((panel) => <GoalPanel key={panel.title} {...panel} />)}</div>}
    {projected != null && <section className="panel portfolio-projection">
      <span>Projeção em {goals.projectionMonths} meses</span><strong>{formatMoney(projected)}</strong>
      <p>Com {formatMoney(goals.projectionMonthly)} por mês e {goals.projectionRate.toLocaleString("pt-BR")}% ao ano, sem descontar inflação ou impostos.{summary.hasMissingValues && " O saldo inicial é estimado."}</p>
    </section>}
    <CollapsibleSection defaultOpen={panels.length === 0} description="Objetivos, alocação ideal e premissas da projeção. Ficam na sua conta." title="Editar metas">
      <form className="portfolio-goals-form" onSubmit={submit}>
        <fieldset className="portfolio-record-form">
          <legend>Objetivos em reais</legend>
          <label className="form-field">Patrimônio desejado<input name="wealth" type="number" min="0.01" step="0.01" defaultValue={goals.wealth ?? ""} /></label>
          <label className="form-field">Meta mensal de proventos<input name="income" type="number" min="0.01" step="0.01" defaultValue={goals.income ?? ""} /></label>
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
