import { useState } from "react";
import { buildComparison } from "../lib/portfolioCharts";
import { formatMonth, formatPercent, getTone } from "../lib/portfolioFormat";
import { LineChart } from "./PortfolioCharts";

const benchmarks = [
  { key: "cdi", label: "CDI", color: "var(--slot-3)", href: "https://dadosabertos.bcb.gov.br/dataset/4391-taxa-de-juros---cdi-acumulada-no-mes" },
  { key: "ipca", label: "IPCA", color: "var(--slot-2)", href: "https://sidra.ibge.gov.br/tabela/1737" },
  { key: "ibov", label: "Ibovespa", color: "var(--slot-5)", href: "https://sistemaswebb3-listados.b3.com.br/indexStatisticsPage/daily-evolution/IBOV?language=pt-br" },
  { key: "ifix", label: "IFIX", color: "var(--slot-4)", href: "https://sistemaswebb3-listados.b3.com.br/indexStatisticsPage/daily-evolution/IFIX?language=pt-br" },
];
const keys = benchmarks.map((item) => item.key);

export default function PortfolioBenchmarks({ rows, benchmarkData }) {
  const [range, setRange] = useState(12);
  const { series, loading, failed, retry } = benchmarkData;
  const { labels, lines } = buildComparison(rows, series, keys, range);
  const months = rows.slice(0, range);
  const missing = series ? benchmarks.filter(({ key }) => months.some((row) => !Number.isFinite(series[key]?.[row.end.slice(0, 7)]))) : [];

  return (
    <section className="panel">
      <div className="portfolio-panel-head">
        <h2>Rentabilidade comparada com índices</h2>
        <select aria-label="Período da comparação" className="portfolio-select" onChange={(event) => setRange(Number(event.target.value))} value={range}>
          <option value={6}>6 meses</option><option value={12}>12 meses</option><option value={24}>2 anos</option><option value={36}>3 anos</option>
        </select>
      </div>
      {rows.length === 0 ? <p className="empty-message">A comparação aparece quando a carteira tiver um mês fechado.</p> : <>
        <LineChart caption="Retorno acumulado no período" labels={labels.map(formatMonth)} series={[
          { key: "portfolio", label: "Carteira", color: "var(--slot-1)", values: lines.portfolio },
          ...(series ? benchmarks.filter(({ key }) => Number.isFinite(lines[key][1])).map(({ key, label, color }) => ({ key, label, color, values: lines[key] })) : []),
        ]} />
        {loading && <p className="portfolio-note" role="status">Consultando CDI, IPCA, Ibovespa e IFIX…</p>}
        {failed && <p className="portfolio-note" role="alert">Não foi possível consultar os índices. <button className="text-button" onClick={retry} type="button">Tentar de novo</button></p>}
        {missing.length > 0 && <p className="portfolio-note">Sem todos os meses neste período: {missing.map((item) => item.label).join(", ")}. A linha para no último mês seguido que foi divulgado.</p>}
        {series && <details className="chart-table">
          <summary>Ver o retorno de cada mês</summary>
          <div className="portfolio-table-scroll"><table>
            <thead><tr><th scope="col">Mês</th><th scope="col">Carteira</th>{benchmarks.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}</tr></thead>
            <tbody>{months.map((row) => {
              const month = row.end.slice(0, 7);
              return <tr key={month}><th scope="row">{formatMonth(month)}</th><td className={getTone(row.monthly)}>{formatPercent(row.monthly)}</td>{keys.map((key) => <td key={key}>{formatPercent(series[key]?.[month])}</td>)}</tr>;
            })}</tbody>
          </table></div>
        </details>}
      </>}
      <p className="portfolio-note">Só meses fechados, todos saindo de zero. No primeiro mês da carteira, os índices contam o mês inteiro. Fontes: {benchmarks.map(({ key, label, href }, index) => <span key={key}>{index > 0 && " · "}<a href={href} rel="noreferrer" target="_blank">{label}</a></span>)}.</p>
    </section>
  );
}
