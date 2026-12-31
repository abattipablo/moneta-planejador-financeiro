import { useMemo } from "react";
import TransactionItem from "../components/TransactionItem";
import { formatSyncTime, getBankSync, getHeldAssets, summarizeDividends, summarizePortfolio, summarizeSpending } from "../lib/daySummary";
import { formatPercent } from "../lib/digests";
import { buildDividends } from "../lib/dividendForecast";
import { formatDate, formatMoney, getToday } from "../lib/finance";
import { usePortfolioHistory } from "../lib/usePortfolioHistory";
import { useTodayData } from "../lib/useTodayData";

const shortDate = (date) => formatDate(date, { day: "2-digit", month: "2-digit" });
const toneOf = (value) => (value > 0 ? "income-text" : value < 0 ? "expense-text" : undefined);
const formatChange = (value) => `${value > 0 ? "+ " : value < 0 ? "− " : ""}${formatMoney(Math.abs(value))}`;

function getBankText({ isLinked, syncedAt }, isSyncing) {
  if (!isLinked) return "Sem banco conectado: valem os lançamentos digitados.";
  const last = syncedAt ? `Banco atualizado em ${formatSyncTime(syncedAt)}` : "O banco ainda não foi atualizado";
  return isSyncing ? `${last}. Buscando de novo...` : last;
}

function Change({ label, total }) {
  if (!total) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd className={toneOf(total.change)}>{formatChange(total.change)} <small>{formatPercent(total.percent)}</small></dd>
    </div>
  );
}

function DividendList({ items, title }) {
  if (items.length === 0) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul className="upcoming-list">
        {items.map((item) => (
          <li key={item.id}>
            <time dateTime={item.paymentDate}>{shortDate(item.paymentDate)}</time>
            <div><strong>{item.assetLabel}</strong>{item.isEstimatedDate && <span>Data estimada</span>}</div>
            <strong>{formatMoney(item.amount)}</strong>
          </li>
        ))}
      </ul>
    </>
  );
}

function Today({
  accounts, budgetMonth, budgets, investmentOperations, investments, marketAssets, onNavigate, onSync, syncStatus, transactions, userId,
}) {
  const today = getToday();
  const history = usePortfolioHistory(userId);
  const held = useMemo(() => getHeldAssets(investments, investmentOperations), [investments, investmentOperations]);
  const live = useTodayData(userId, held);
  const spending = useMemo(() => summarizeSpending({ transactions, budgets, budgetMonth, today }), [transactions, budgets, budgetMonth, today]);
  const portfolio = useMemo(() => summarizePortfolio(held, live.quotes ?? []), [held, live.quotes]);
  const dividends = useMemo(() => summarizeDividends(buildDividends({
    investments, operations: investmentOperations, assets: marketAssets, payments: history.data.payments, today,
  }), today), [history.data.payments, investmentOperations, investments, marketAssets, today]);

  const bank = getBankSync(accounts);
  const names = new Map(accounts.map((account) => [account.id, account.name]));
  const { budget } = spending;
  const isBusy = syncStatus.isSyncing || live.isLoading;
  const news = live.news?.items ?? [];

  function refresh() {
    if (bank.isLinked) onSync();
    live.refresh();
  }

  return (
    <section className="today-page">
      <header className="page-header">
        <div>
          <h1>Hoje</h1>
          <p>{formatDate(today, { weekday: "long", day: "numeric", month: "long" })}</p>
        </div>
        <div className="header-actions">
          <button className="secondary-button" disabled={isBusy} onClick={refresh} type="button">{isBusy ? "Atualizando..." : "Atualizar"}</button>
        </div>
      </header>

      <section aria-label="Gastos de hoje" className="wealth-card">
        <div>
          <span>Gastos de hoje</span>
          <strong>{formatMoney(spending.total)}</strong>
          <small role="status">{getBankText(bank, syncStatus.isSyncing)}</small>
        </div>
        {budget && (
          <dl>
            <div><dt>{budget.left < 0 ? "Passou do orçamento" : "Resta no mês"}</dt><dd>{formatMoney(Math.abs(budget.left))}</dd></div>
            <div><dt>Orçamentos do mês</dt><dd>{formatMoney(budget.limit)}</dd></div>
          </dl>
        )}
      </section>
      {syncStatus.error && <p className="data-error" role="alert">O banco não foi atualizado agora: {syncStatus.error}</p>}

      <div className="today-grid">
        <article className="panel">
          <h2>O que foi comprado</h2>
          {spending.items.length > 0
            ? spending.items.map((item) => <TransactionItem accountName={names.get(item.accountId)} key={item.id} showDate={false} transaction={item} />)
            : <p className="empty-message">Nenhum gasto registrado hoje.</p>}
          {spending.paidBack > 0 && <p className="paid-back-note">Outras pessoas também devolveram {formatMoney(spending.paidBack)} sem compra identificada. Esse valor já saiu do total de hoje.</p>}
        </article>

        <article className="panel">
          <div className="panel-title-row">
            <h2>O que resta do orçamento</h2>
            <button className="text-button" onClick={() => onNavigate("Orçamentos")} type="button">{budget ? "Ver todos" : "Criar"}</button>
          </div>
          {budget ? (
            <ul className="today-budgets">
              {budget.categories.map((item) => (
                <li key={item.category}>
                  <span>{item.category}</span>
                  <strong className={item.left < 0 ? "expense-text" : undefined}>{item.left < 0 ? `Passou ${formatMoney(-item.left)}` : formatMoney(item.left)}</strong>
                  <span className="category-bar-track"><span style={{ width: `${Math.min(100, item.spent / item.limit * 100)}%` }} /></span>
                  <small>{formatMoney(item.spent)} de {formatMoney(item.limit)}</small>
                </li>
              ))}
            </ul>
          ) : <p className="empty-message">Você não tem orçamentos neste mês.</p>}
        </article>

        <article className="panel">
          <div className="panel-title-row">
            <h2>Carteira</h2>
            <button className="text-button" onClick={() => onNavigate("Investimentos")} type="button">Ver tudo</button>
          </div>
          {held.length === 0 && <p className="empty-message">Cadastre seus ativos em Investimentos para ver a variação.</p>}
          {held.length > 0 && portfolio.items.length === 0 && (
            <p className="empty-message">{live.isLoading || !(live.error || live.quotes) ? "Consultando os preços..." : live.error || "Os preços não responderam agora."}</p>
          )}
          {portfolio.items.length > 0 && (
            <>
              <dl className="today-changes">
                <Change label={portfolio.marketDate === today ? "Bolsa hoje" : `Bolsa no pregão de ${shortDate(portfolio.marketDate)}`} total={portfolio.market} />
                <Change label="Cripto em 24 horas" total={portfolio.crypto} />
              </dl>
              <ul className="today-assets">
                {portfolio.items.map((item) => (
                  <li key={item.ticker}>
                    <strong>{item.ticker}</strong>
                    <span>{formatMoney(item.price)}</span>
                    <strong className={toneOf(item.change)}>{formatPercent(item.percent)}</strong>
                  </li>
                ))}
              </ul>
              {live.error && <p>Preços da última consulta. {live.error}</p>}
              {portfolio.missing.length > 0 && <p>Sem preço agora: {portfolio.missing.join(", ")}.</p>}
            </>
          )}
          <DividendList items={dividends.today} title="Proventos de hoje" />
          <DividendList items={dividends.upcoming} title="Próximos proventos" />
          {held.length > 0 && dividends.today.length + dividends.upcoming.length === 0 && <p>Nenhum provento previsto para os próximos 30 dias.</p>}
        </article>

        <article className="panel">
          <h2>Notícias dos seus ativos</h2>
          {news.length > 0 ? (
            <ul className="today-news">
              {news.map((item) => (
                <li key={item.url}>
                  <a href={item.url} rel="noopener noreferrer" target="_blank">{item.title}</a>
                  <span>{item.tickers.join(", ")} · {item.source} · {formatSyncTime(item.publishedAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-message">
              {held.length === 0 ? "As notícias aparecem quando você tem ativos cadastrados."
                : live.isLoading || !(live.error || live.news) ? "Buscando notícias..."
                  : live.error || (live.news.isStale ? "As notícias não responderam agora. Tente de novo mais tarde." : "Nenhuma notícia dos seus ativos nos últimos 3 dias.")}
            </p>
          )}
          {news.length > 0 && live.news.isStale && live.news.updatedAt && <p>Notícias buscadas em {formatSyncTime(live.news.updatedAt)}.</p>}
          {news.length > 0 && <p>Manchetes do Google Notícias. Não são recomendação de compra ou venda.</p>}
        </article>
      </div>
    </section>
  );
}

export default Today;
