const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const colors = {
  stocks: "var(--action)", fiis: "var(--ochre)", etfs: "var(--terracotta)",
  "fixed-income": "var(--moss)", treasury: "#a26ad5", crypto: "#438ac4", other: "var(--muted)",
};

function AllocationChart({ groups, scope }) {
  let offset = 0;
  const slices = [];
  for (const group of groups) {
    if (group.currentValue <= 0 || scope.currentValue <= 0) continue;
    const start = offset;
    offset = Math.min(offset + group.currentValue / scope.currentValue * 100, 100);
    slices.push({ ...group, start, end: offset, color: colors[group.key] ?? colors.other });
  }
  const gradient = slices.map(({ start, end, color }) => `${color} ${start}% ${end}%`).join(", ");

  return (
    <section className="panel portfolio-allocation">
      <h2>{scope.hasMissingValues ? "Alocação estimada" : "Alocação da carteira"}</h2>
      {scope.hasMissingValues && <p>Posições sem saldo ou cotação entram pelo custo.</p>}
      {slices.length === 0 ? <p>Sem saldo disponível para calcular a distribuição.</p> : (
        <div className="portfolio-allocation-layout">
          <div className="portfolio-donut" aria-hidden="true" style={{ background: `conic-gradient(${gradient})` }} />
          <dl>
            {slices.map((slice) => (
              <div key={slice.key}>
                <dt><i aria-hidden="true" style={{ background: slice.color }} />{slice.label}</dt>
                <dd>{percent.format(slice.currentValue / scope.currentValue)} · {money.format(slice.currentValue)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}

export default function PortfolioOverview({ scope, groups, allocationOnly = false, income = null, performance = null }) {
  const capitalGain = (scope.openResult ?? 0) + scope.realizedResult;
  const profit = capitalGain + (income?.allTotal ?? 0);
  const tone = (value) => value < 0 ? "expense-text" : "income-text";

  return (
    <>
      {!allocationOnly && <section className="investment-totals investment-highlights" aria-label="Resumo dos investimentos">
        <article><span>{scope.hasMissingValues ? "Patrimônio estimado" : "Patrimônio total"}</span><strong>{money.format(scope.currentValue)}</strong><small>Valor aplicado: {money.format(scope.cost)}</small><small>{scope.hasMissingValues ? "Sem preço atual, vale o custo." : `${scope.count} ${scope.count === 1 ? "posição" : "posições"}`}</small></article>
        <article><span>Lucro total</span><strong className={tone(profit)}>{money.format(profit)}</strong><small>Valorização e vendas: {money.format(capitalGain)}</small><small>Proventos: {money.format(income.allTotal)}</small></article>
        <article><span>Proventos em 12 meses</span><strong>{money.format(income.trailingTotal)}</strong><small>Total: {money.format(income.allTotal)}</small><small>A receber: {money.format(income.announcedTotal)}</small></article>
        <article><span>Rentabilidade total</span><strong className={performance?.total == null ? "" : tone(performance.total)}>{performance?.total == null ? "—" : percent.format(performance.total)}</strong><small>{performance ? `12 meses: ${performance.trailing == null ? "ainda sem histórico" : percent.format(performance.trailing)}` : "Calculada para a carteira inteira."}</small></article>
      </section>}
      <AllocationChart groups={groups} scope={scope} />
    </>
  );
}
