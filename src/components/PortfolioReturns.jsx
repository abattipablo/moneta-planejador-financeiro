const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const formatPortfolioReturn = (value) => value == null ? "Indisponível" : percent.format(value);
const dateLabel = (value) => value?.split("-").reverse().join("/");

export default function PortfolioReturns({ returns, summary, loading, error, onOpenWealth, onRetry }) {
  const openReturn = !summary.hasMissingValues && summary.cost > 0 && summary.openResult != null
    ? summary.openResult / summary.cost : null;
  const currentResult = <section className="panel">
    <h2>Resultado das posições abertas</h2>
    <p><strong>{summary.count === 0 || summary.openResult == null ? "Indisponível" : money.format(summary.openResult)}</strong>
      {openReturn != null && ` · ${percent.format(openReturn)} sobre o custo atual`}</p>
    {summary.hasMissingValues && <p>Resultado parcial: atualize as cotações ou informe os saldos de renda fixa para calcular o percentual.</p>}
    <p>Compara o valor atual com o custo das posições. Não é rentabilidade por período e não inclui vendas nem proventos.</p>
  </section>;
  if (loading || error) return <>{currentResult}<section className="panel portfolio-history-panel">
    <p role={error ? "alert" : "status"}>{error ? "Não foi possível carregar saldos e fluxos." : "Carregando histórico…"}</p>
    {error && <button className="secondary-button" type="button" onClick={onRetry}>Tentar novamente</button>}
  </section></>;
  const metrics = [
    ["Último mês fechado", returns.month], ["Ano até o último saldo", returns.year],
    ["Últimos 12 meses fechados", returns.trailing], ["Acumulado entre saldos", returns.cumulative],
  ];
  const chartRows = returns.datedReturns.slice(-12);
  const useCumulative = chartRows.some((row) => row.cumulative != null);
  const chartValue = (row) => useCumulative ? row.cumulative : row.interval;
  const scale = chartRows.reduce((max, row) => Math.max(max, Math.abs(chartValue(row) ?? 0)), 0);
  return <>
    {currentResult}
    <section className="panel portfolio-history-panel">
      <h2>Dados para rentabilidade histórica</h2>
      <p>{returns.snapshotCount < 2
        ? `${returns.snapshotCount === 0 ? "Ainda não há saldos registrados" : "Há apenas um saldo registrado"}. Registre saldos de fim de dia em pelo menos duas datas diferentes.`
        : "O acumulado pode ser calculado entre datas registradas. Mês, ano e 12 meses também precisam dos saldos nas respectivas datas de corte."}</p>
      <button type="button" className="secondary-button" onClick={onOpenWealth}>Gerenciar saldos em Patrimônio</button>
    </section>
    <section className="investment-totals portfolio-history-panel" aria-label="Indicadores de rentabilidade">
      {metrics.map(([label, value]) => <article key={label}><span>{label}</span><strong>{formatPortfolioReturn(value)}</strong></article>)}
    </section>
    {chartRows.some((row) => chartValue(row) != null) && <section className="panel portfolio-history-panel">
      <h2>{useCumulative ? "Evolução do retorno acumulado" : "Retorno entre saldos consecutivos"}</h2>
      <p>{useCumulative ? "Acumulado desde o primeiro saldo, nas datas registradas." : "Cada valor compara o saldo com o registro imediatamente anterior. Lacunas não são preenchidas."}</p>
      {chartRows.map((row) => {
        const value = chartValue(row);
        return <div className="portfolio-month" key={row.date}>
          <strong>{dateLabel(row.date)} · {formatPortfolioReturn(value)}</strong>
          {value != null && <div className="portfolio-month-bar" aria-hidden="true"><span style={{ width: `${scale ? Math.abs(value) / scale * 100 : 0}%`, background: value < 0 ? "var(--negative)" : "var(--action)" }} /></div>}
        </div>;
      })}
    </section>}
    <section className="panel portfolio-history-panel">
      <h2>Retornos mensais</h2>
      {returns.latest && <p>Último saldo registrado: {dateLabel(returns.latest)}.</p>}
      <p>Retorno encadeado com fluxos no fim do dia. Cada aporte ou retirada precisa de um saldo na mesma data. Os períodos fechados exigem saldos nas datas de corte; lacunas não são preenchidas.</p>
      <p>Inclua o caixa nos saldos e registre todos os fluxos externos. Proventos mantidos na carteira já fazem parte do saldo; pagamentos retirados entram como retirada.</p>
      {returns.missingDates.length > 0 && <p>Há fluxos sem saldo na mesma data: {returns.missingDates.slice(0, 5).map(dateLabel).join(", ")}{returns.missingDates.length > 5 ? "…" : "."}</p>}
      {returns.rows.length === 0 ? <p>Não há meses fechados entre os saldos registrados.</p> : (
        <div className="portfolio-table-scroll">
          <table className="portfolio-return-table">
            <thead><tr><th scope="col">Mês</th><th scope="col">No mês</th><th scope="col">No ano</th><th scope="col">Desde o primeiro saldo</th></tr></thead>
            <tbody>{returns.rows.map((row) => <tr key={row.end}><th scope="row">{row.end.slice(0, 7).split("-").reverse().join("/")}</th><td>{formatPortfolioReturn(row.monthly)}</td><td>{formatPortfolioReturn(row.year)}</td><td>{formatPortfolioReturn(row.cumulative)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <p>Os retornos acima usam saldos de fechamento nas datas civis de corte.</p>
    </section>
  </>;
}
