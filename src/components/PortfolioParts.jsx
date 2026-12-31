import { formatPercent, getTone } from "../lib/portfolioFormat";

// Traços próprios em uma grade de 24 por 24, no mesmo estilo do menu.
const icons = {
  overview: "M5 18a8 8 0 1 1 14 0M12 14l4-5",
  dividends: "M4 7c0-4 12-4 12 0s-12 4-12 0v5c0 4 12 4 12 0V7M8 15v3c0 4 12 4 12 0v-5c0-1.500-1.700-2.500-4-2.800",
  returns: "M4 4v16h16M8 14l3-4 3 2 5-6",
  wealth: "M4 11h16v8H4zM8 11V7a4 4 0 0 1 8 0v4M12 14v2",
  planning: "M12 4a8 8 0 1 0 8 8M12 8a4 4 0 1 0 4 4M12 12l8-8M17 4v3h3",
  analysis: "M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500 20 20M8 11.500l2-2 1.500 1.500 2-2.500",
  operations: "M6 4h12v16H6zM9 9h6M9 13h6M9 17h3",
  profit: "M12 4v16M16 7.500c-1-1-2.300-1.500-4-1.500-5 0-5 5.500 0 6s5 6 0 6c-1.700 0-3-.500-4-1.500",
  change: "M4 17l5-5 3 3 7-8M14 7h5v5",
};

export function PortfolioIcon({ name }) {
  return <svg aria-hidden="true" className="nav-icon" viewBox="0 0 24 24"><path d={icons[name]} /></svg>;
}

/** Percentual com seta e cor. A seta evita depender só da cor. */
export function Change({ value }) {
  if (!Number.isFinite(value)) return <span>—</span>;
  return <span className={`portfolio-change ${getTone(value)}`}>{formatPercent(value)}{value !== 0 && <i aria-hidden="true">{value > 0 ? "▲" : "▼"}</i>}</span>;
}

export function ClassSelect({ groups, value, onChange, label = "Tipo de ativo" }) {
  return <select aria-label={label} className="portfolio-select" onChange={(event) => onChange(event.target.value)} value={value}>
    <option value="all">Todos os tipos</option>
    {groups.map((group) => <option key={group.key} value={group.key}>{group.label}</option>)}
  </select>;
}

export function Segmented({ label, options, value, onChange }) {
  return <div aria-label={label} className="portfolio-segmented" role="group">{options.map(([key, text]) => (
    <button aria-pressed={value === key} key={key} onClick={() => onChange(key)} type="button">{text}</button>
  ))}</div>;
}
