import { useMemo, useState } from "react";
import MonthForecast from "../components/MonthForecast";
import MonthlyChart from "../components/MonthlyChart";
import TransactionItem from "../components/TransactionItem";
import {
  addDays, CARD_TYPE, expensesByCategory, filterByPeriod, formatDate, formatMoney, formatMonth, getAccountBalance,
  getCardBill, getToday, getUpcoming, monthlySeries, shiftMonth, sumOwnExpense, sumType, sumUnmatched,
} from "../lib/finance";
import { buildPortfolio } from "../lib/investmentPortfolio";

function getPeriodLabel(period) {
  const [type, value] = period.split(":");
  if (type === "month") return formatMonth(value);
  if (type === "range") return value === "12" ? "últimos 12 meses" : `últimos ${value} meses`;
  if (type === "days") return `últimos ${value} dias`;
  return value;
}

function Comparison({ current, label, previous }) {
  if (!previous) return null;
  const change = Math.round((current / previous - 1) * 100);
  if (change === 0) return <small>Igual {label === "mês anterior" ? "ao mês anterior" : `aos ${label}`}</small>;
  return <small>{Math.abs(change)}% {change > 0 ? "a mais" : "a menos"} que {label === "mês anterior" ? "no mês anterior" : `nos ${label}`}</small>;
}

/** Só compara quando o histórico cobre o período anterior inteiro, para não parecer que o gasto subiu. */
function getPreviousDays(transactions, count, today) {
  const start = addDays(today, 1 - count * 2);
  if (!transactions.some((item) => item.date && item.date <= start)) return [];
  return filterByPeriod(transactions, `days:${count}`, addDays(today, -count));
}

function Overview({
  accounts, budgets, fixedIncomeInvestments, investmentOperations, investmentQuotes, investments,
  marketAssets, onNavigate, onSync, onViewTransactions, syncStatus, transactions, userId,
}) {
  const today = getToday();
  const currentMonth = today.slice(0, 7);
  const months = [...new Set([currentMonth, ...transactions.map((item) => item.date?.slice(0, 7)).filter(Boolean)])]
    .sort((first, second) => second.localeCompare(first));
  const years = [...new Set(months.map((month) => month.slice(0, 4)))];
  const [period, setPeriod] = useState(() => {
    const latest = months.find((month) => month <= currentMonth && transactions.some((item) => item.date?.startsWith(month)));
    return `month:${latest ?? currentMonth}`;
  });
  const [periodType, periodValue] = period.split(":");
  const isMonth = periodType === "month";

  const portfolio = useMemo(
    () => buildPortfolio({ investments, investmentOperations, investmentQuotes, fixedIncomeInvestments }).summary,
    [investments, investmentOperations, investmentQuotes, fixedIncomeInvestments],
  );
  const items = filterByPeriod(transactions, period, today);
  const income = sumType(items, "income");
  const expense = sumOwnExpense(items);
  const paidBack = sumUnmatched(items);
  const invested = sumType(items, "investment");
  // No mês atual, compara com os mesmos dias do mês anterior para não parecer que gastou menos.
  const previousItems = isMonth
    ? filterByPeriod(transactions, `month:${shiftMonth(periodValue, -1)}`, today)
      .filter((item) => periodValue !== currentMonth || item.date.slice(8) <= today.slice(8))
    : periodType === "days" ? getPreviousDays(transactions, Number(periodValue), today) : [];
  const previousLabel = isMonth ? "mês anterior" : `${periodValue} dias anteriores`;
  const categories = expensesByCategory(items);
  const categoryTotal = categories.reduce((total, item) => total + item.total, 0);

  const balance = accounts.filter((account) => account.type !== CARD_TYPE)
    .reduce((total, account) => total + getAccountBalance(account, transactions, today), 0);
  const bills = accounts.reduce((total, account) => total + (getCardBill(account, today)?.amount ?? 0), 0);
  const upcoming = getUpcoming(accounts, transactions, today);
  const linked = accounts.filter((account) => account.bankId);
  const lastSync = linked.map((account) => account.bankSyncedAt).filter(Boolean).sort()[0];
  const overBudget = isMonth ? budgets.filter((budget) => (
    budget.month.startsWith(periodValue) &&
    (categories.find((item) => item.category === budget.category)?.total ?? 0) > budget.limitAmount
  )) : [];
  const recent = items.filter((item) => item.date <= today)
    .sort((first, second) => second.date.localeCompare(first.date)).slice(0, 6);
  const names = new Map(accounts.map((account) => [account.id, account.name]));

  return (
    <section className="overview-page">
      <header className="page-header overview-header">
        <div>
          <h1>Olá, Pablo</h1>
          <p>Seu panorama financeiro de {getPeriodLabel(period)}.</p>
        </div>
        <div className="header-actions">
          {linked.length > 0 ? (
            <button className="secondary-button" disabled={syncStatus.isSyncing} onClick={onSync} type="button">
              {syncStatus.isSyncing ? "Buscando no banco..." : "Atualizar gastos"}
            </button>
          ) : (
            <button className="secondary-button" onClick={() => onNavigate("Open Finance")} type="button">Conectar banco</button>
          )}
          <label className="overview-filter">
            <span>Período</span>
            <select onChange={(event) => setPeriod(event.target.value)} value={period}>
              <optgroup label="Por mês">
                {months.map((month) => <option key={month} value={`month:${month}`}>{formatMonth(month)}</option>)}
              </optgroup>
              <optgroup label="Períodos">
                <option value="days:30">Últimos 30 dias</option>
                <option value="days:60">Últimos 60 dias</option>
                <option value="days:90">Últimos 90 dias</option>
                <option value="range:3">Últimos 3 meses</option>
                <option value="range:6">Últimos 6 meses</option>
                <option value="range:12">Últimos 12 meses</option>
              </optgroup>
              <optgroup label="Por ano">
                {years.map((year) => <option key={year} value={`year:${year}`}>{year}</option>)}
              </optgroup>
            </select>
          </label>
        </div>
      </header>

      {(syncStatus.error || syncStatus.message) && (
        <p className={syncStatus.error ? "data-error" : "sync-message"} role="status">{syncStatus.error || syncStatus.message}</p>
      )}
      {overBudget.length > 0 && (
        <p className="data-error">
          Orçamento estourado em {overBudget.map((budget) => budget.category).join(", ")}.{" "}
          <button className="text-button" onClick={() => onNavigate("Orçamentos")} type="button">Ver orçamentos</button>
        </p>
      )}

      <section className="wealth-card" aria-label="Patrimônio">
        <div>
          <span>Patrimônio hoje</span>
          <strong>{formatMoney(balance + portfolio.currentValue - bills)}</strong>
          {lastSync && <small>Banco atualizado em {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(lastSync))}</small>}
        </div>
        <dl>
          <div><dt>Contas</dt><dd>{formatMoney(balance)}</dd></div>
          <div><dt>Investimentos</dt><dd>{formatMoney(portfolio.currentValue)}</dd></div>
          <div><dt>Faturas em aberto</dt><dd>{bills > 0 && "− "}{formatMoney(bills)}</dd></div>
        </dl>
      </section>

      <MonthForecast
        accounts={accounts} investmentOperations={investmentOperations} investments={investments}
        marketAssets={marketAssets} today={today} transactions={transactions} userId={userId}
      />

      <section className="summary-grid">
        <article className="summary-card">
          <span>Receitas</span>
          <strong className="income-text">{formatMoney(income)}</strong>
          <Comparison current={income} label={previousLabel} previous={sumType(previousItems, "income")} />
        </article>
        <article className="summary-card">
          <span>Despesas</span>
          <strong className="expense-text">{formatMoney(expense)}</strong>
          <Comparison current={expense} label={previousLabel} previous={sumOwnExpense(previousItems)} />
        </article>
        <article className="summary-card">
          <span>Saldo do período</span>
          <strong>{formatMoney(income - expense)}</strong>
          <small>Receitas menos despesas</small>
        </article>
        <article className="summary-card">
          <span>Taxa de economia</span>
          <strong className="savings-text">{(income > 0 ? invested / income * 100 : 0).toFixed(1).replace(".", ",")}%</strong>
          <small>{formatMoney(invested)} investidos</small>
        </article>
      </section>

      <section className="overview-insights">
        <article className="panel">
          <h2>Receitas e despesas</h2>
          <MonthlyChart series={monthlySeries(transactions, isMonth ? periodValue : currentMonth)} />
        </article>

        <article className="panel">
          <h2>Próximos 30 dias</h2>
          {upcoming.length > 0 ? (
            <>
              <p>{formatMoney(upcoming.reduce((total, item) => total + item.amount, 0))} previstos</p>
              <ul className="upcoming-list">
                {upcoming.slice(0, 6).map((item) => (
                  <li key={item.key}>
                    <time dateTime={item.date}>{formatDate(item.date, { day: "2-digit", month: "2-digit" })}</time>
                    <div><strong>{item.name}</strong><span>{item.kind}</span></div>
                    <strong>{formatMoney(item.amount)}</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="empty-message">Faturas e cobranças que se repetem todo mês aparecem aqui.</p>}
        </article>
      </section>

      <section className="overview-insights is-even">
        <article className="panel">
          <h2>Despesas por categoria</h2>
          {categories.length > 0 ? (
            <div className="category-list">
              {categories.slice(0, 8).map((item) => (
                <button
                  key={item.category}
                  onClick={() => onViewTransactions({ category: item.category, type: "expense", month: isMonth ? periodValue : periodType === "days" ? period : "" })}
                  title={`Ver lançamentos de ${item.category}`}
                  type="button"
                >
                  <span>{item.category}</span>
                  <span>{formatMoney(item.total)} <small>{Math.round(item.total / categoryTotal * 100)}%</small></span>
                  <span className="category-bar-track"><span style={{ width: `${item.total / categories[0].total * 100}%` }} /></span>
                </button>
              ))}
            </div>
          ) : <p className="empty-message">Não há despesas neste período.</p>}
          {paidBack > 0 && <p className="paid-back-note">Outras pessoas também devolveram {formatMoney(paidBack)} sem compra identificada. Esse valor já saiu do total de despesas.</p>}
        </article>

        <article className="panel">
          <div className="panel-title-row">
            <h2>Lançamentos recentes</h2>
            <button className="text-button" onClick={() => onViewTransactions()} type="button">Ver todos</button>
          </div>
          {recent.length > 0
            ? recent.map((item) => <TransactionItem accountName={names.get(item.accountId)} key={item.id} transaction={item} />)
            : <p className="empty-message">Nenhum lançamento neste período.</p>}
        </article>
      </section>
    </section>
  );
}

export default Overview;
