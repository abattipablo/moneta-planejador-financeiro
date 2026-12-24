import { useState } from "react";
import { formatMoney } from "../lib/finance";
import { formatMonths } from "../lib/tools";

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

/** Crescimento ano a ano, separado entre o que foi depositado e os juros. */
function GrowthChart({ years }) {
  const [selected, setSelected] = useState(null);
  const highest = Math.max(...years.map((item) => item.total), 1);
  const step = Math.ceil(years.length / 10);
  const active = years.find((item) => item.month === selected) ?? years.at(-1);

  return (
    <div className="tool-chart">
      <p aria-live="polite"><strong>{formatMonths(active.month)}: {formatMoney(active.total)}</strong>, sendo {formatMoney(active.total - active.applied)} de juros</p>
      <div className="wealth-chart">
        <div aria-hidden="true" className="wealth-scale">{[1, 0.5, 0].map((share) => <span key={share}>{compact.format(highest * share)}</span>)}</div>
        <div className="wealth-columns">
          {years.map((item, index) => (
            <button
              aria-label={`${formatMonths(item.month)}: ${formatMoney(item.total)}`}
              aria-pressed={item === active}
              className="wealth-column"
              key={item.month}
              onClick={() => setSelected(item.month)}
              onFocus={() => setSelected(item.month)}
              onMouseEnter={() => setSelected(item.month)}
              type="button"
            >
              <span className="wealth-bars">
                {item.total > item.applied && <span className="wealth-gain" style={{ height: `${(item.total - item.applied) / highest * 100}%` }} />}
                <span className="wealth-applied" style={{ height: `${Math.min(item.applied, item.total) / highest * 100}%` }} />
              </span>
              <small>{(years.length - 1 - index) % step === 0 ? index + 1 : "\u00a0"}</small>
            </button>
          ))}
        </div>
      </div>
      <p className="wealth-legend"><span><i className="wealth-applied" />Depositado</span><span><i className="wealth-gain" />Juros</span><span>Em anos</span></p>
      <details className="chart-table">
        <summary>Ver em tabela</summary>
        <table>
          <thead><tr><th scope="col">Ano</th><th scope="col">Depositado</th><th scope="col">Total</th></tr></thead>
          <tbody>{years.map((item, index) => <tr key={item.month}><th scope="row">{index + 1}</th><td>{formatMoney(item.applied)}</td><td>{formatMoney(item.total)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

export default GrowthChart;
