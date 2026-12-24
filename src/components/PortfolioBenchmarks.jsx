import { useState } from "react";
import { supabase } from "../lib/supabase";

const benchmarks = [
  { key: "cdi", label: "CDI", href: "https://dadosabertos.bcb.gov.br/dataset/4391-taxa-de-juros---cdi-acumulada-no-mes" },
  { key: "ipca", label: "IPCA", href: "https://sidra.ibge.gov.br/tabela/1737" },
  { key: "ibov", label: "Ibovespa", href: "https://sistemaswebb3-listados.b3.com.br/indexStatisticsPage/daily-evolution/IBOV?language=pt-br" },
  { key: "ifix", label: "IFIX", href: "https://sistemaswebb3-listados.b3.com.br/indexStatisticsPage/daily-evolution/IFIX?language=pt-br" },
];
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const formatReturn = (value) => Number.isFinite(value) ? percent.format(value) : "Indisponível";
const monthOffset = (key) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
const chartSeries = [
  { key: "portfolio", label: "Carteira", color: "var(--ink)" },
  { ...benchmarks[0], color: "var(--positive)" },
  { ...benchmarks[1], color: "var(--ochre)" },
  { ...benchmarks[2], color: "#7b81d9" },
  { ...benchmarks[3], color: "var(--negative)" },
];

function BenchmarkChart({ months, series }) {
  if (months.length < 2 || !benchmarks.some(({ key }) => Object.keys(series[key] ?? {}).length)) return null;
  const ordered = [...months].reverse();
  const first = monthOffset(ordered[0].end);
  const span = monthOffset(ordered.at(-1).end) - first;
  const values = ordered.flatMap((row) => [
    row.monthly, ...benchmarks.map(({ key }) => series[key]?.[row.end.slice(0, 7)]),
  ]).filter(Number.isFinite);
  const scale = Math.max(0.01, ...values.map(Math.abs));
  const y = (value) => 70 - value / scale * 60;

  return (
    <figure style={{ margin: "1rem 0" }}>
      <figcaption>Retornos mensais: comparação por série</figcaption>
      <svg viewBox="0 0 480 140" aria-hidden="true" style={{ display: "block", width: "100%", maxHeight: "18rem" }}>
        <line x1="10" y1={y(0)} x2="470" y2={y(0)} stroke="var(--line)" />
        {chartSeries.map(({ key, color }) => {
          const points = ordered.map((row) => ({
            offset: monthOffset(row.end) - first,
            value: key === "portfolio" ? row.monthly : series[key]?.[row.end.slice(0, 7)],
          }));
          const x = (offset) => 10 + offset / span * 460;
          return <g key={key}>{points.map(({ offset, value }, index) => {
            if (!Number.isFinite(value)) return null;
            const previous = points[index - 1];
            const connected = Number.isFinite(previous?.value) && previous.offset === offset - 1;
            return <g key={offset}>
              {connected && <line x1={x(previous.offset)} y1={y(previous.value)} x2={x(offset)} y2={y(value)} stroke={color} strokeWidth="2" />}
              <circle cx={x(offset)} cy={y(value)} r="2.5" fill={color} />
            </g>;
          })}</g>;
        })}
      </svg>
      <p>{chartSeries.map(({ key, color, label }, index) => <span key={key}>{index > 0 && " · "}<span aria-hidden="true" style={{ display: "inline-block", width: ".6em", height: ".6em", marginRight: ".3em", background: color, borderRadius: "50%" }} />{label}</span>)}</p>
    </figure>
  );
}

export default function PortfolioBenchmarks({ returns }) {
  const [result, setResult] = useState(null);
  const [requestKey, setRequestKey] = useState("");
  const last = returns.rows.map((row) => row.end.slice(0, 7)).sort().at(-1);
  const lastOffset = last ? monthOffset(last) : 0;
  const months = returns.rows.filter((row) => {
    const offset = monthOffset(row.end);
    return Number.isFinite(row.monthly) && offset <= lastOffset && offset > lastOffset - 36;
  }).sort((a, b) => b.end.localeCompare(a.end));
  const keys = months.map((row) => row.end.slice(0, 7));
  const key = keys.join(",");
  const current = result?.key === key ? result : null;
  const loading = requestKey === key && requestKey !== "";

  async function refresh() {
    setRequestKey(key);
    try {
      const { data, error } = await supabase.functions.invoke("benchmark-data", { body: { months: keys } });
      if (error || !data?.series) throw new Error("Referências indisponíveis.");
      setResult({ key, series: data.series });
    } catch {
      setResult({ key, error: true });
    } finally {
      setRequestKey("");
    }
  }

  return (
    <section className="panel portfolio-history-panel">
      <div className="panel-title-row">
        <h2>Comparação com referências</h2>
        {keys.length > 0 && <button className="secondary-button" type="button" disabled={Boolean(requestKey)} onClick={refresh}>{loading ? "Consultando…" : "Consultar referências"}</button>}
      </div>
      <p>Compara retornos mensais nos mesmos meses fechados da carteira, dentro da janela de até 36 meses. CDI e IPCA usam as taxas mensais oficiais; Ibovespa e IFIX usam a variação entre fechamentos mensais em pontos.</p>
      {keys.length === 0 && <p>Indisponível. É preciso ter pelo menos um mês com retorno calculável.</p>}
      {current?.error && <p role="alert">Não foi possível consultar as referências. Tente novamente.</p>}
      {current?.series && <BenchmarkChart months={months} series={current.series} />}
      {current?.series && (
        <div className="portfolio-table-scroll">
          <table className="portfolio-return-table">
            <thead><tr><th scope="col">Mês</th><th scope="col">Carteira</th>{benchmarks.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
            <tbody>{months.map((row) => {
              const month = row.end.slice(0, 7);
              return <tr key={month}><th scope="row">{month.split("-").reverse().join("/")}</th><td>{formatReturn(row.monthly)}</td>{benchmarks.map(({ key }) => <td key={key}>{formatReturn(current.series[key]?.[month])}</td>)}</tr>;
            })}</tbody>
          </table>
        </div>
      )}
      <p>Fontes: {benchmarks.map(({ key, label, href }, index) => <span key={key}>{index > 0 && " · "}<a href={href} target="_blank" rel="noreferrer">{label}</a></span>)}.</p>
    </section>
  );
}
