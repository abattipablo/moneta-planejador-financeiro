import { useMemo, useState } from "react";
import { buildSlices } from "../lib/portfolioCharts";
import { formatMoney, formatPercent } from "../lib/portfolioFormat";
import { buildConcentration } from "../lib/portfolioPlanning";
import { classColors, classNames, paintSlices } from "../lib/portfolioColors";
import { DonutChart } from "./PortfolioCharts";
import { ClassSelect, Segmented } from "./PortfolioParts";

const paintClasses = (classes) => classes.filter((item) => item.value > 0).map((item) => ({ ...item, color: classColors[item.key] }));

/** Distribuição por classe. Ao escolher uma classe, mostra os ativos dela. */
export function AllocationPanel({ groups, summary }) {
  const [classKey, setClassKey] = useState("all");
  const group = groups.find((item) => item.key === classKey);
  const scope = group ?? summary;
  const slices = useMemo(() => {
    const { assets, classes } = buildConcentration(group ? [group] : groups, scope);
    return group ? paintSlices(buildSlices(assets)) : paintClasses(classes);
  }, [group, groups, scope]);

  return <section className="panel">
    <div className="portfolio-panel-head"><h2>Ativos na carteira</h2><ClassSelect groups={groups.filter((item) => item.count > 0)} onChange={setClassKey} value={group ? classKey : "all"} /></div>
    {slices.length === 0 ? <p className="empty-message">Sem saldo para mostrar a distribuição.</p> : <DonutChart slices={slices} total={scope.currentValue} />}
    {scope.hasMissingValues && <p className="portfolio-note">Ativos sem preço atual entram pelo custo.</p>}
  </section>;
}

/** Tabela completa da distribuição, com a meta de cada classe quando ela existe. */
export function ConsolidationPanel({ groups, summary, targets }) {
  const [view, setView] = useState("classes");
  const [showIdeal, setShowIdeal] = useState(false);
  const { assets, classes } = useMemo(() => buildConcentration(groups, summary), [groups, summary]);
  const isAssets = view === "assets";
  const slices = isAssets ? paintSlices(buildSlices(assets)) : paintClasses(classes);
  const colors = new Map(slices.map((slice) => [slice.key, slice.color]));
  const hasTargets = Object.keys(targets ?? {}).length > 0;
  const withIdeal = showIdeal && hasTargets && !isAssets;
  // Classes com meta e ainda sem nenhum ativo também aparecem na comparação.
  const missing = withIdeal ? Object.keys(targets).filter((key) => targets[key] > 0 && !classes.some((item) => item.key === key))
    .map((key) => ({ key, label: classNames[key], value: 0, share: 0 })) : [];
  const rows = isAssets ? assets : [...classes, ...missing];

  return <section className="panel">
    <div className="portfolio-panel-head">
      <h2>Consolidação do patrimônio</h2>
      <Segmented label="Agrupar por" onChange={setView} options={[["classes", "Tipos de ativo"], ["assets", "Ativos"]]} value={view} />
      {hasTargets && !isAssets && <label className="portfolio-check"><input checked={showIdeal} onChange={(event) => setShowIdeal(event.target.checked)} type="checkbox" />Mostrar posição ideal</label>}
    </div>
    {slices.length === 0 ? <p className="empty-message">Nenhuma posição aberta para analisar.</p> : <DonutChart slices={slices} total={summary.currentValue}>
      <div className="portfolio-table-scroll"><table className="portfolio-return-table">
        <thead><tr><th scope="col">{isAssets ? "Ativo" : "Tipo"}</th><th scope="col">Saldo</th><th scope="col">% na carteira</th>{withIdeal && <><th scope="col">Ideal</th><th scope="col">Diferença</th></>}</tr></thead>
        <tbody>{rows.map((row) => {
          const target = targets?.[row.key];
          const difference = row.share * 100 - target;
          return <tr key={row.key}>
            <th scope="row"><i aria-hidden="true" className="portfolio-dot" style={{ background: colors.get(row.key) ?? classColors[isAssets ? "other" : row.key] }} />{row.label}{row.estimated && <small> · pelo custo</small>}</th>
            <td>{formatMoney(row.value)}</td><td><strong>{formatPercent(row.share)}</strong></td>
            {withIdeal && <><td>{Number.isFinite(target) ? formatPercent(target / 100) : "—"}</td>
              <td>{!Number.isFinite(target) ? "—" : Math.abs(difference) < 0.01 ? "Na meta" : `${Math.abs(difference).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} p.p. ${difference > 0 ? "acima" : "abaixo"}`}</td></>}
          </tr>;
        })}</tbody>
      </table></div>
    </DonutChart>}
  </section>;
}
