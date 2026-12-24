const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const format = (value) => value == null ? "—" : percent.format(value);
const tone = (value) => value == null ? "" : value < 0 ? "expense-text" : "income-text";

/** Rentabilidade calculada a partir das compras, sem depender de saldos digitados. */
export default function PerformanceSummary({ performance }) {
  if (performance.months.length === 0) return <section className="panel"><h2>Rentabilidade da carteira</h2><p>Registre uma compra para começar o cálculo.</p></section>;
  const month = performance.months.at(-1);
  const metrics = [["Neste mês", month.monthly], ["Neste ano", performance.year], ["Últimos 12 meses", performance.trailing], ["Desde o início", performance.total]];
  return <>
    <section className="investment-totals investment-highlights" aria-label="Rentabilidade da carteira">
      {metrics.map(([label, value]) => <article key={label}><span>{label}</span><strong className={tone(value)}>{format(value)}</strong>{label === "Últimos 12 meses" && value == null && <small>A carteira tem menos de 12 meses.</small>}</article>)}
    </section>
    <section className="panel portfolio-history-panel">
      <h2>Rentabilidade mês a mês</h2>
      <p>Conta valorização, vendas e proventos. Dinheiro novo não entra como ganho.</p>
      <div className="portfolio-table-scroll"><table className="portfolio-return-table">
        <thead><tr><th scope="col">Mês</th><th scope="col">No mês</th><th scope="col">No ano</th><th scope="col">Desde o início</th></tr></thead>
        <tbody>{performance.rows.map((row) => <tr key={row.end}><th scope="row">{row.end.slice(0, 7).split("-").reverse().join("/")}</th>{[row.monthly, row.year, row.cumulative].map((value, index) => <td className={tone(value)} key={index}>{format(value)}</td>)}</tr>)}</tbody>
      </table></div>
      {performance.rows.length === 0 && <p>O primeiro mês fechado aparece aqui na virada do mês.</p>}
      <p>Na renda fixa só se conhece o valor de hoje, então o rendimento é dividido por igual desde a aplicação.</p>
      {performance.unpriced.length > 0 && <p>Sem histórico de preço: {performance.unpriced.join(", ")}. Nesses, vale o preço da compra até o mês atual.</p>}
    </section>
  </>;
}
