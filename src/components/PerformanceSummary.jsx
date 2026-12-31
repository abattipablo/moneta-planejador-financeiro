import { formatMoney, formatPercent, formatPrice, formatMonth, getTone } from "../lib/portfolioFormat";
import { getAssetResult } from "../lib/portfolioPerformance";
import CollapsibleSection from "./CollapsibleSection";
import { Change } from "./PortfolioParts";

/** Rentabilidade calculada a partir das compras, sem depender de saldos digitados. */
export function PerformanceCards({ performance }) {
  const month = performance.months.at(-1);
  const metrics = [["Total", performance.total, "Desde o início"], ["Últimos 12 meses", performance.trailing, performance.trailing === null ? "Menos de 12 meses de carteira" : null], ["Neste ano", performance.year], ["Neste mês", month?.monthly ?? null]];
  return <section aria-label="Rentabilidade da carteira" className="panel portfolio-stats">
    <dl>{metrics.map(([label, value, note]) => <div key={label}><dt>{label}{note && <small>{note}</small>}</dt><dd><Change value={value} /></dd></div>)}</dl>
  </section>;
}

export function AssetPerformance({ positions, dividends, today }) {
  const rows = positions.filter((position) => position.totalQuantity > 0)
    .map((position) => ({ ...position, result: getAssetResult(position, dividends, today) }))
    .sort((first, second) => (second.result.profitability ?? -Infinity) - (first.result.profitability ?? -Infinity));
  if (rows.length === 0) return null;
  return <CollapsibleSection defaultOpen description="Valorização, vendas e proventos de cada um." meta={rows.length === 1 ? "1 ativo" : `${rows.length} ativos`} title="Rentabilidade por ativo">
    <div className="portfolio-table-scroll"><table className="portfolio-return-table">
      <thead><tr><th scope="col">Ativo</th><th scope="col">Preço médio</th><th scope="col">Preço atual</th><th scope="col">Proventos</th><th scope="col">Rentabilidade</th><th scope="col">Resultado</th></tr></thead>
      <tbody>{rows.map(({ id, ticker, averagePrice, currentPrice, result }) => <tr key={id}>
        <th scope="row">{ticker}</th><td>{formatPrice(averagePrice)}</td><td>{currentPrice === null ? "Sem preço" : formatPrice(currentPrice)}</td><td>{formatMoney(result.dividends)}</td>
        <td><Change value={result.profitability} /></td><td className={getTone(result.profit)}><strong>{result.profit === null ? "—" : formatMoney(result.profit)}</strong></td>
      </tr>)}</tbody>
    </table></div>
    <p className="portfolio-note">Conta valorização, vendas e proventos sobre tudo o que foi comprado. Renda fixa fica de fora porque só se conhece o valor de hoje.</p>
  </CollapsibleSection>;
}

export function MonthlyPerformance({ performance }) {
  const count = performance.rows.length;
  return <CollapsibleSection description="Retorno de cada mês fechado." meta={count === 1 ? "1 mês" : `${count} meses`} title="Rentabilidade mês a mês">
    {performance.rows.length === 0 ? <p className="empty-message">O primeiro mês fechado aparece aqui na virada do mês.</p> : <div className="portfolio-table-scroll is-tall"><table className="portfolio-return-table">
      <thead><tr><th scope="col">Mês</th><th scope="col">No mês</th><th scope="col">No ano</th><th scope="col">Desde o início</th></tr></thead>
      <tbody>{performance.rows.map((row) => <tr key={row.end}><th scope="row">{formatMonth(row.end.slice(0, 7))}</th>{[row.monthly, row.year, row.cumulative].map((value, index) => <td className={getTone(value)} key={index}>{formatPercent(value)}</td>)}</tr>)}</tbody>
    </table></div>}
    <p className="portfolio-note">Dinheiro novo não entra como ganho. Na renda fixa, o rendimento é dividido por igual desde a aplicação.{performance.unpriced.length > 0 && ` Sem histórico de preço: ${performance.unpriced.join(", ")}. Nesses, vale o preço da compra até o mês atual.`}</p>
  </CollapsibleSection>;
}
