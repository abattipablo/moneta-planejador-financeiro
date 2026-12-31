import { formatMoney, formatPercent, getTone } from "../lib/portfolioFormat";
import { Change, PortfolioIcon } from "./PortfolioParts";

/** As quatro caixas do topo do Resumo. */
export default function PortfolioOverview({ summary, income, performance }) {
  const capitalGain = (summary.openResult ?? 0) + summary.realizedResult;
  const profit = capitalGain + income.allTotal;
  const change = !summary.hasMissingValues && summary.cost > 0 ? summary.openResult / summary.cost : null;

  return (
    <section aria-label="Resumo dos investimentos" className="portfolio-cards">
      <article className="is-main">
        <PortfolioIcon name="wealth" />
        <h2>{summary.hasMissingValues ? "Patrimônio estimado" : "Patrimônio total"}</h2>
        <p><strong>{formatMoney(summary.currentValue)}</strong>{change !== null && <Change value={change} />}</p>
        <dl><div><dt>Valor aplicado</dt><dd>{formatMoney(summary.cost)}</dd></div></dl>
        {summary.hasMissingValues && <small>Ativos sem preço atual entram pelo custo.</small>}
      </article>
      <article>
        <PortfolioIcon name="profit" />
        <h2>{profit < 0 ? "Prejuízo total" : "Lucro total"}</h2>
        <p><strong className={getTone(profit)}>{formatMoney(profit)}</strong></p>
        <dl>
          <div><dt>Valorização e vendas</dt><dd>{formatMoney(capitalGain)}</dd></div>
          <div><dt>Proventos</dt><dd>{formatMoney(income.allTotal)}</dd></div>
        </dl>
      </article>
      <article>
        <PortfolioIcon name="dividends" />
        <h2>Proventos (12 meses)</h2>
        <p><strong>{formatMoney(income.trailingTotal)}</strong></p>
        <dl>
          <div><dt>Total</dt><dd>{formatMoney(income.allTotal)}</dd></div>
          <div><dt>A receber</dt><dd>{formatMoney(income.announcedTotal)}</dd></div>
        </dl>
      </article>
      <article className="is-double">
        <PortfolioIcon name="change" />
        <div><h2>Variação</h2><p><strong><Change value={change} /></strong></p>
          <dl><div><dt>{summary.hasMissingValues ? "Variação parcial (R$)" : "Variação (R$)"}</dt><dd>{summary.openResult === null ? "—" : formatMoney(summary.openResult)}</dd></div></dl></div>
        <div><h2>Rentabilidade</h2><p><strong><Change value={performance.total} /></strong></p>
          <dl><div><dt>Em 12 meses</dt><dd>{performance.trailing === null ? "Sem histórico" : formatPercent(performance.trailing)}</dd></div></dl></div>
      </article>
    </section>
  );
}
