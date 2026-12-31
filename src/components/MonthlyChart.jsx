import { useState } from "react";
import { formatMoney, formatMonth } from "../lib/finance";
import { useWidth } from "../lib/useWidth";

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const plot = { left: 54, right: 8, top: 10, bottom: 26 };
const barWidth = 20;

function niceMaximum(value) {
  if (value <= 0) return 100;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map((factor) => factor * step).find((candidate) => candidate >= value);
}

// Topo arredondado e base reta, apoiada no eixo.
function barPath(x, y, barHeight) {
  const radius = Math.min(4, barHeight);
  return `M${x} ${y + barHeight}v${radius - barHeight}q0 ${-radius} ${radius} ${-radius}h${barWidth - radius * 2}q${radius} 0 ${radius} ${radius}v${barHeight - radius}z`;
}

function MonthlyChart({ series }) {
  const [active, setActive] = useState(null);
  const [svgRef, width] = useWidth();
  const height = Math.round(Math.min(340, Math.max(190, width * 0.33)));
  const maximum = niceMaximum(Math.max(...series.flatMap((item) => [item.income, item.expense])));
  const plotHeight = height - plot.top - plot.bottom;
  const slot = (width - plot.left - plot.right) / series.length;
  const toY = (value) => plot.top + plotHeight * (1 - value / maximum);
  const selected = active === null ? null : series[active];

  return (
    <>
      <div className="chart-legend">
        <span><i className="legend-income" />Receitas</span>
        <span><i className="legend-expense" />Despesas</span>
      </div>

      <div className="chart-box" onPointerLeave={() => setActive(null)}>
        <svg aria-label="Receitas e despesas por mês" className="monthly-chart" ref={svgRef} role="group" viewBox={`0 0 ${width} ${height}`}>
          {[0, 0.5, 1].map((share) => (
            <g key={share}>
              <line x1={plot.left} x2={width - plot.right} y1={toY(maximum * share)} y2={toY(maximum * share)} />
              <text textAnchor="end" x={plot.left - 8} y={toY(maximum * share) + 4}>{compact.format(maximum * share)}</text>
            </g>
          ))}
          {series.map((item, index) => {
            const center = plot.left + slot * (index + 0.5);
            return (
              <g key={item.month}>
                {active === index && <rect className="chart-highlight" height={plotHeight} rx="6" width={slot - 8} x={center - slot / 2 + 4} y={plot.top} />}
                {item.income > 0 && <path className="bar-income" d={barPath(center - barWidth - 1, toY(item.income), toY(0) - toY(item.income))} />}
                {item.expense > 0 && <path className="bar-expense" d={barPath(center + 1, toY(item.expense), toY(0) - toY(item.expense))} />}
                <text textAnchor="middle" x={center} y={height - 6}>{formatMonth(item.month, "short").replace(".", "")}</text>
                <rect
                  aria-label={`${formatMonth(item.month)}: receitas ${formatMoney(item.income)}, despesas ${formatMoney(item.expense)}`}
                  className="chart-hit"
                  height={height}
                  onBlur={() => setActive(null)}
                  onFocus={() => setActive(index)}
                  onPointerEnter={() => setActive(index)}
                  role="img"
                  tabIndex="0"
                  width={slot}
                  x={center - slot / 2}
                  y="0"
                />
              </g>
            );
          })}
        </svg>

        {selected && (
          <div className="chart-tooltip" style={{ left: `${Math.min(80, Math.max(20, (plot.left + slot * (active + 0.5)) / width * 100))}%` }}>
            <strong>{formatMonth(selected.month)}</strong>
            <span><i className="legend-income" />Receitas <b>{formatMoney(selected.income)}</b></span>
            <span><i className="legend-expense" />Despesas <b>{formatMoney(selected.expense)}</b></span>
            <span>Sobra <b>{formatMoney(selected.income - selected.expense)}</b></span>
          </div>
        )}
      </div>

      <details className="chart-table">
        <summary>Ver em tabela</summary>
        <table>
          <thead><tr><th>Mês</th><th>Receitas</th><th>Despesas</th></tr></thead>
          <tbody>
            {series.map((item) => (
              <tr key={item.month}><td>{formatMonth(item.month)}</td><td>{formatMoney(item.income)}</td><td>{formatMoney(item.expense)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

export default MonthlyChart;
