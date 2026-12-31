import { useMemo, useState } from "react";
import { projectYearlyIncome } from "../lib/dividendForecast";
import { buildIncomeBars, buildSlices, filterByClass, getIncomeStart } from "../lib/portfolioCharts";
import { paintSlices } from "../lib/portfolioColors";
import { formatDate, formatMoney, formatMonth, formatPercent, formatQuantity } from "../lib/portfolioFormat";
import { summarizePayments } from "../lib/portfolioHistory";
import CollapsibleSection from "./CollapsibleSection";
import { ColumnChart, DonutChart } from "./PortfolioCharts";
import { HistoryStatus, RecordList } from "./PortfolioHistory";
import { ClassSelect, Segmented } from "./PortfolioParts";

const perUnitFormatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
const isReceived = (payment, today) => payment.status === "received" && payment.paymentDate <= today;

/** Uma linha por provento, com a data-com e a quantidade que deram direito a ele. */
function PaymentTable({ rows, today }) {
  const [limit, setLimit] = useState(12);
  return <>
    <div className="portfolio-table-scroll"><table className="portfolio-return-table">
      <thead><tr><th scope="col">Ativo</th><th scope="col">Situação</th><th scope="col">Tipo</th><th scope="col">Data-com</th><th scope="col">Pagamento</th><th scope="col">Quantidade</th><th scope="col">Por cota</th><th scope="col">Valor líquido</th></tr></thead>
      <tbody>{rows.slice(0, limit).map((row) => <tr key={row.id}>
        <th scope="row">{row.assetLabel}</th>
        <td><span className={isReceived(row, today) ? "portfolio-pill is-paid" : "portfolio-pill is-pending"}>{isReceived(row, today) ? "Recebido" : "A receber"}</span>{row.isProjected && <small className="portfolio-line">se mantiver as cotas</small>}</td>
        <td>{row.kinds?.length > 0 ? row.kinds.join(" e ") : "—"}</td>
        <td>{formatDate(row.comDate ?? row.exDate)}</td>
        <td>{row.isEstimatedDate && "≈ "}{formatDate(row.paymentDate)}</td>
        <td>{row.eligibleQuantity == null ? "—" : formatQuantity(row.eligibleQuantity)}</td>
        <td>{row.amountPerUnit == null ? "—" : perUnitFormatter.format(row.amountPerUnit)}</td>
        <td><strong>{formatMoney(row.amount)}</strong>{row.grossAmount - row.amount >= 0.01 && <small className="portfolio-line">{formatMoney(row.grossAmount)} menos {formatMoney(row.grossAmount - row.amount)} de IR</small>}</td>
      </tr>)}</tbody>
    </table></div>
    {rows.length > limit && <button className="secondary-button show-more" onClick={() => setLimit((current) => current + 24)} type="button">Mostrar mais ({rows.length - limit})</button>}
  </>;
}

export default function PortfolioDividends({ history, payments, positions, groups, fixedIncomeInvestments, marketAssets, today, assetLabels, incomeGoal }) {
  const [mode, setMode] = useState("month");
  const [range, setRange] = useState("12");
  const [classKey, setClassKey] = useState("all");
  const [asset, setAsset] = useState("");
  const [status, setStatus] = useState("all");
  const scope = useMemo(() => {
    const inClass = filterByClass({ classKey, groups, positions, fixedIncomeInvestments, payments });
    const labels = [...new Set(inClass.payments.map((payment) => payment.assetLabel))].sort();
    const selected = labels.includes(asset) ? asset : "";
    return {
      labels, selected,
      payments: selected ? inClass.payments.filter((payment) => payment.assetLabel === selected) : inClass.payments,
      positions: selected ? inClass.positions.filter((position) => position.ticker === selected) : inClass.positions,
    };
  }, [asset, classKey, fixedIncomeInvestments, groups, payments, positions]);

  if (history.loading || history.error) return <HistoryStatus history={history} />;

  const totals = summarizePayments(scope.payments, today);
  const yearlyIncome = projectYearlyIncome({ positions: scope.positions, assets: marketAssets, today });
  const bars = buildIncomeBars(scope.payments, today, { mode, range });
  const start = getIncomeStart(range, today);
  const inRange = scope.payments.filter((payment) => payment.paymentDate.slice(0, 7) >= start);
  const byAsset = new Map();
  for (const payment of inRange) {
    if (isReceived(payment, today)) byAsset.set(payment.assetLabel, (byAsset.get(payment.assetLabel) ?? 0) + payment.amount);
  }
  const received = [...byAsset.values()].reduce((total, value) => total + value, 0);
  const assets = [...byAsset].map(([label, value]) => ({ key: label, label, value, share: value / received })).sort((first, second) => second.value - first.value);
  const slices = paintSlices(buildSlices(assets));
  const colors = new Map(slices.map((slice) => [slice.key, slice.color]));
  const rows = inRange.filter((payment) => status === "all" || isReceived(payment, today) === (status === "received"));
  const isFiltered = classKey !== "all" || scope.selected !== "";
  const metrics = [
    ["Total recebido", totals.allTotal], ["Últimos 12 meses", totals.trailingTotal], ["Média mensal (12 meses)", totals.trailingAverage],
    ["Recebido no ano", totals.yearTotal], ["Recebido no mês", totals.monthTotal], ["A receber", totals.announcedTotal], ["Previsto para 12 meses", yearlyIncome],
  ];

  function changeMode(next) {
    setMode(next);
    setRange(next === "year" ? "all" : "12");
  }

  return <>
    <div className="portfolio-toolbar">
      <select aria-label="Período" className="portfolio-select" onChange={(event) => setRange(event.target.value)} value={range}>
        <option value="12">12 meses e futuros</option><option value="year">Este ano</option><option value="all">Todo o período</option>
      </select>
      <ClassSelect groups={groups} onChange={setClassKey} value={classKey} />
      <select aria-label="Ativo" className="portfolio-select" onChange={(event) => setAsset(event.target.value)} value={scope.selected}>
        <option value="">Todos os ativos</option>{scope.labels.map((label) => <option key={label}>{label}</option>)}
      </select>
    </div>
    <div className="portfolio-split is-side">
      <section aria-label="Resumo de proventos" className="panel portfolio-stats">
        <dl>{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{formatMoney(value)}</dd></div>)}</dl>
        {incomeGoal > 0 && !isFiltered && <div className="portfolio-goal-line">
          <span>Meta da média mensal<b>{formatPercent(totals.trailingAverage / incomeGoal)}</b></span>
          <progress aria-label="Progresso da meta de proventos" max={incomeGoal} value={Math.min(totals.trailingAverage, incomeGoal)} />
          <small>{formatMoney(totals.trailingAverage)} de {formatMoney(incomeGoal)}</small>
        </div>}
      </section>
      <section className="panel">
        <div className="portfolio-panel-head"><h2>Evolução de proventos</h2><Segmented label="Agrupar proventos" onChange={changeMode} options={[["month", "Mensal"], ["year", "Anual"]]} value={mode} /></div>
        {bars.length === 0 ? <p className="empty-message">Nenhum provento neste período.</p> : <ColumnChart
          average={mode === "month" && range === "12" && totals.trailingAverage > 0 ? { value: totals.trailingAverage, label: "Média mensal" } : null}
          caption="Proventos por período" isTall labels={bars.map((bar) => formatMonth(bar.key))}
          series={[
            { key: "received", label: "Recebidos", color: "var(--chart-received)", values: bars.map((bar) => bar.received) },
            { key: "announced", label: "A receber", color: "var(--chart-announced)", values: bars.map((bar) => bar.announced) },
          ]}
        />}
      </section>
    </div>
    <section className="panel">
      <div className="portfolio-panel-head"><h2>Proventos por ativo</h2></div>
      {assets.length === 0 ? <p className="empty-message">Nenhum provento recebido neste período.</p> : <DonutChart slices={slices} total={received} totalLabel="Recebido">
        <ul className="portfolio-ranking">{assets.map((item) => <li key={item.key}>
          <strong>{item.label}</strong><span>{formatPercent(item.share)}</span><b>{formatMoney(item.value)}</b>
          <i aria-hidden="true"><i style={{ width: `${item.value / assets[0].value * 100}%`, background: colors.get(item.key) ?? "var(--slot-rest)" }} /></i>
        </li>)}</ul>
      </DonutChart>}
    </section>
    <section className="panel">
      <div className="portfolio-panel-head"><h2>Meus proventos</h2><Segmented label="Situação" onChange={setStatus} options={[["all", "Todos"], ["received", "Recebidos"], ["announced", "A receber"]]} value={status} /></div>
      {rows.length === 0 ? <p className="empty-message">Nenhum provento para mostrar.</p> : <PaymentTable key={`${status}${range}${classKey}${scope.selected}`} rows={rows} today={today} />}
      <p className="portfolio-note">Calculado pela quantidade que você tinha na data-com. O JCP já aparece sem o imposto, e o que o banco confirmou substitui o cálculo.{rows.some((payment) => payment.isEstimatedDate) && " O sinal ≈ marca data de pagamento estimada, e nesses casos o valor pode estar antes do imposto."} Proventos não mudam o seu saldo: só entram na carteira quando você registrar uma nova compra.</p>
    </section>
    <CollapsibleSection className="market-indicators" description="Confirmados pelo banco ou digitados por você." meta={`${history.data.payments.length} registros`} title="Proventos registrados à mão ou pelo banco">
      <RecordList kind="payments" records={history.data.payments} history={history} today={today} assetLabels={assetLabels} />
    </CollapsibleSection>
  </>;
}
