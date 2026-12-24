import { useState } from "react";
import { allocationClasses, projectPortfolio } from "../lib/portfolioGoals";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const amount = (fields, key) => fields.get(key) === "" ? null : Number(fields.get(key));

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

  const metrics = [
    [summary.hasMissingValues ? "Posições estimadas (sem caixa)" : "Posições (sem caixa)", summary.count ? summary.currentValue : null, goals.wealth],
    ["Proventos recebidos no mês", historyAvailable ? monthlyIncome : null, goals.income],
    ["Aportes registrados no mês", historyAvailable ? monthlyDeposits : null, goals.deposit],
  ];
  const canProject = summary.count > 0 && [goals.projectionMonthly, goals.projectionRate, goals.projectionMonths].every(Number.isFinite);
  const projected = canProject ? projectPortfolio(summary.currentValue, goals.projectionMonthly, goals.projectionRate, goals.projectionMonths) : null;

  return <>
    <section className="panel portfolio-history-panel">
      <h2>Metas da carteira</h2>
      <p>Metas e premissas ficam na sua conta e valem em qualquer aparelho. O progresso patrimonial usa o valor das posições, sem caixa.</p>
      <dl className="portfolio-class-totals">
        {metrics.map(([label, current, target]) => <div key={label}><dt>{label}</dt><dd>
          {current == null ? "Indisponível" : money.format(current)}
          {target > 0 && <> de {money.format(target)}{current != null && ` · ${percent.format(current / target)}`}</>}
        </dd></div>)}
      </dl>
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
      {projected != null && <p>Projeção em {goals.projectionMonths} meses: <strong>{money.format(projected)}</strong>. Usa aportes no fim de cada mês e a taxa informada, sem descontar inflação ou impostos.{summary.hasMissingValues && " O saldo inicial é estimado."}</p>}
    </section>
  </>;
}
