import { useState } from "react";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const label = (month) => `${month.slice(5)}/${month.slice(2, 4)}`;

/** Patrimônio no fim de cada mês, separado entre o que foi aplicado e o ganho. */
export default function WealthChart({ months }) {
  const [range, setRange] = useState("12");
  const [selected, setSelected] = useState(null);
  const visible = range === "all" ? months : months.slice(-13);
  if (visible.length === 0) return null;
  const highest = Math.max(...visible.map((item) => Math.max(item.value, item.applied)), 1);
  const unit = 10 ** Math.floor(Math.log10(highest));
  const scale = Math.ceil(highest / unit * 2) / 2 * unit;
  const active = visible.find((item) => item.month === selected) ?? visible.at(-1);
  const gain = active.value - active.applied;

  return (
    <section className="panel portfolio-history-panel">
      <div className="panel-title-row">
        <h2>Evolução do patrimônio</h2>
        <select aria-label="Período do gráfico" className="wealth-range" value={range} onChange={(event) => setRange(event.target.value)}>
          <option value="12">Últimos 12 meses</option><option value="all">Desde o início</option>
        </select>
      </div>
      <p className="wealth-reading" aria-live="polite"><strong>{label(active.month)} · {money.format(active.value)}</strong> {money.format(active.applied)} aplicados · <span className={gain < 0 ? "expense-text" : "income-text"}>{gain < 0 ? "perda" : "ganho"} de {money.format(Math.abs(gain))}</span></p>
      <div className="wealth-chart">
        <div className="wealth-scale" aria-hidden="true">{[1, 0.5, 0].map((step) => <span key={step}>{compact.format(scale * step)}</span>)}</div>
        <div className="wealth-columns">
          {visible.map((item, index) => {
            const base = Math.min(item.value, item.applied);
            const step = Math.ceil(visible.length / 13);
            return (
              <button aria-label={`${label(item.month)}: ${money.format(item.value)}`} aria-pressed={item === active} className="wealth-column" key={item.month} onClick={() => setSelected(item.month)} onFocus={() => setSelected(item.month)} onMouseEnter={() => setSelected(item.month)} type="button">
                <span className="wealth-bars">
                  {item.value !== item.applied && <span className={item.value > item.applied ? "wealth-gain" : "wealth-loss"} style={{ height: `${Math.abs(item.value - item.applied) / scale * 100}%` }} />}
                  <span className="wealth-applied" style={{ height: `${base / scale * 100}%` }} />
                </span>
                <small>{(visible.length - 1 - index) % step === 0 ? label(item.month) : "\u00a0"}</small>
              </button>
            );
          })}
        </div>
      </div>
      <p className="wealth-legend"><span><i className="wealth-applied" />Valor aplicado</span><span><i className="wealth-gain" />Ganho</span><span><i className="wealth-loss" />Perda</span></p>
    </section>
  );
}
