import { useState } from "react";
import { formatMoney } from "../lib/finance";
import { formatMonths } from "../lib/tools";

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

const units = {
  year: { axis: "Em anos", column: "Ano", label: (item, index) => index + 1 },
  age: { axis: "Idade", column: "Idade" },
  month: { axis: "Em meses", column: "Mês", label: (item) => item.month },
};

/** Crescimento do dinheiro, separado entre o que foi depositado e os juros. `target` desenha a linha da meta. */
function GrowthChart({ describe = (item) => formatMonths(item.month), startAge = 0, target = null, unit = "year", years }) {
  const [selected, setSelected] = useState(null);
  const highest = Math.max(...years.map((item) => item.total), target ?? 0, 1);
  const { axis, column, label = (item, index) => startAge + index + 1 } = units[unit];
  const step = Math.ceil(years.length / 10);
  const active = years.find((item) => item.month === selected) ?? years.at(-1);

  return (
    <div className="tool-chart">
      <p aria-live="polite"><strong>{describe(active)}: {formatMoney(active.total)}</strong>{active.total - active.applied > 0.005 && `, sendo ${formatMoney(active.total - active.applied)} de juros`}</p>
      <div className="wealth-chart">
        <div aria-hidden="true" className="wealth-scale">{[1, 0.5, 0].map((share) => <span key={share}>{compact.format(highest * share)}</span>)}</div>
        <div className={target ? "wealth-columns has-target" : "wealth-columns"}>
          {target > 0 && <span aria-hidden="true" className="wealth-target"><i style={{ bottom: `${target / highest * 100}%` }} /></span>}
          {years.map((item, index) => (
            <button
              aria-label={`${describe(item)}: ${formatMoney(item.total)}`}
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
              <small>{(years.length - 1 - index) % step === 0 ? label(item, index) : "\u00a0"}</small>
            </button>
          ))}
        </div>
      </div>
      <p className="wealth-legend"><span><i className="wealth-applied" />Depositado</span><span><i className="wealth-gain" />Juros</span>{target > 0 && <span><i className="wealth-target-key" />Meta</span>}<span>{axis}</span></p>
      <details className="chart-table">
        <summary>Ver em tabela</summary>
        <table>
          <thead><tr><th scope="col">{column}</th><th scope="col">Depositado</th><th scope="col">Total</th></tr></thead>
          <tbody>{years.map((item, index) => <tr key={item.month}><th scope="row">{label(item, index)}</th><td>{formatMoney(item.applied)}</td><td>{formatMoney(item.total)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

export default GrowthChart;
