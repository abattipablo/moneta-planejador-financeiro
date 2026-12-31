import { useState } from "react";
import { formatMoney, formatMonth, formatPercent, getTone } from "../lib/portfolioFormat";
import { ColumnChart } from "./PortfolioCharts";
import { ClassSelect } from "./PortfolioParts";

/** Patrimônio no fim de cada mês, separado entre o que foi aplicado e o ganho. */
export default function WealthChart({ months, groups, classKey, onClassChange }) {
  const [range, setRange] = useState("12");
  const visible = range === "all" ? months : months.slice(-Number(range) - 1);
  const pick = (getValue) => visible.map(getValue);
  const hasLoss = visible.some((item) => item.value < item.applied);

  return (
    <section className="panel">
      <div className="portfolio-panel-head">
        <h2>Evolução do patrimônio</h2>
        <select aria-label="Período do gráfico" className="portfolio-select" onChange={(event) => setRange(event.target.value)} value={range}>
          <option value="12">12 meses</option><option value="24">2 anos</option><option value="all">Desde o início</option>
        </select>
        <ClassSelect groups={groups} onChange={onClassChange} value={classKey} />
      </div>
      {visible.length === 0 ? <p className="empty-message">Nenhuma compra registrada para montar o gráfico.</p> : <ColumnChart
        caption="Patrimônio no fim de cada mês"
        labels={pick((item) => formatMonth(item.month))}
        renderExtra={(index) => {
          const { value, applied } = visible[index];
          return <><span>Patrimônio<b>{formatMoney(value)}</b></span>{applied > 0 && <span>Variação<b className={getTone(value - applied)}>{formatPercent(value / applied - 1)}</b></span>}</>;
        }}
        series={[
          { key: "applied", label: "Valor aplicado", color: "var(--chart-applied)", shown: pick((item) => item.applied), values: pick((item) => Math.min(item.value, item.applied)) },
          { key: "gain", label: "Ganho", color: "var(--chart-gain)", values: pick((item) => Math.max(item.value - item.applied, 0)) },
          ...(hasLoss ? [{ key: "loss", label: "Perda", color: "var(--chart-loss)", values: pick((item) => Math.max(item.applied - item.value, 0)) }] : []),
        ]}
      />}
    </section>
  );
}
