import { useState } from "react";
import { groupByProfile } from "../lib/portfolioAnalysis";
import { buildSlices } from "../lib/portfolioCharts";
import { paintSlices } from "../lib/portfolioColors";
import { formatMoney, formatPercent } from "../lib/portfolioFormat";
import { buildConcentration } from "../lib/portfolioPlanning";
import CollapsibleSection from "./CollapsibleSection";
import { DonutChart } from "./PortfolioCharts";
import { Segmented } from "./PortfolioParts";

const views = {
  stocks: [["assets", "Ativos"], ["sector", "Por setor"], ["segment", "Por segmento"]],
  fiis: [["assets", "Ativos"], ["segment", "Por segmento"]],
};

function ClassPanel({ group, profileData }) {
  const [view, setView] = useState("assets");
  const options = views[group.key];
  const isAssets = view === "assets";
  const rows = isAssets
    ? buildConcentration([group], group).assets
    : groupByProfile(group.positions.map((position) => ({ ticker: position.ticker, value: position.currentValue ?? position.positionCost })), profileData.items, view);
  const slices = paintSlices(buildSlices(rows));
  const rest = slices.find((slice) => slice.key === "rest");
  if (rest && !isAssets) rest.label = "Outros";
  const colors = new Map(slices.map((slice) => [slice.key, slice.color]));

  return <CollapsibleSection className="class-panel" defaultOpen meta={formatMoney(group.currentValue)} title={group.label}>
    {options && <Segmented label={`Dividir ${group.label}`} onChange={setView} options={options} value={view} />}
    {!isAssets && profileData.isLoading && <p className="portfolio-note" role="status">Buscando setor e segmento…</p>}
    {!isAssets && profileData.failed && <p className="portfolio-note" role="alert">Não foi possível buscar setor e segmento agora. <button className="text-button" onClick={profileData.retry} type="button">Tentar de novo</button></p>}
    <DonutChart slices={slices} total={group.currentValue}>
      <ul className="portfolio-ranking">{rows.map((row) => (
        <li key={row.key} title={row.detail}>
          <strong>{row.label}{row.tickers && <small>{row.tickers.join(", ")}</small>}</strong><span>{formatPercent(row.share)}</span><b>{formatMoney(row.value)}</b>
          <i aria-hidden="true"><i style={{ width: `${row.value / rows[0].value * 100}%`, background: colors.get(row.key) ?? "var(--slot-rest)" }} /></i>
        </li>
      ))}</ul>
    </DonutChart>
    {!isAssets && <p className="portfolio-note">Classificação do Fundamentus. “Multicategoria” e “Outros” são os nomes que ele usa.</p>}
  </CollapsibleSection>;
}

/** Um gráfico para cada tipo de ativo, com os percentuais dentro do próprio tipo. */
export default function PortfolioClasses({ groups, profileData }) {
  const visible = groups.filter((group) => group.count > 0 && group.currentValue > 0);
  if (visible.length === 0) return null;
  return <div className="class-panels">{visible.map((group) => <ClassPanel group={group} key={group.key} profileData={profileData} />)}</div>;
}
