import { useMemo } from "react";
import { findRecurring, formatDate, formatMoney } from "../lib/finance";

function Recurring({ accounts, onViewTransactions, transactions }) {
  const items = useMemo(() => findRecurring(transactions), [transactions]);
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  const increases = items.filter((item) => item.change > 0);

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Recorrências</h1>
          <p>Cobranças que se repetem todo mês, encontradas nos seus lançamentos.</p>
        </div>
      </header>

      <section className="transaction-totals" aria-label="Resumo das recorrências">
        <article><span>Por mês</span><strong>{formatMoney(total)}</strong></article>
        <article><span>Em um ano</span><strong>{formatMoney(total * 12)}</strong></article>
        <article><span>Ficaram mais caras</span><strong className={increases.length ? "expense-text" : ""}>{increases.length}</strong></article>
      </section>

      <section className="panel recurring-panel">
        <div className="panel-title-row">
          <h2>Suas recorrências</h2>
          <span>{items.length} {items.length === 1 ? "cobrança" : "cobranças"}</span>
        </div>
        {items.length > 0 ? items.map((item) => (
          <article className="recurring-row" key={item.key}>
            <div>
              <strong>{item.name}</strong>
              <span>{item.category} · {item.occurrences} cobranças seguidas</span>
            </div>
            <div>
              <strong>{formatDate(item.nextDate)}</strong>
              <span>Próxima prevista</span>
            </div>
            <div>
              <strong>{formatMoney(item.amount)}</strong>
              {item.change !== 0 && (
                <span className={item.change > 0 ? "expense-text" : "income-text"}>
                  {item.change > 0 ? "Subiu" : "Caiu"} {formatMoney(Math.abs(item.change))}
                </span>
              )}
            </div>
            <button className="text-button" onClick={() => onViewTransactions({ search: item.name })} type="button">Ver lançamentos</button>
          </article>
        )) : (
          <p className="empty-message">
            {accounts.length === 0
              ? "Cadastre ou conecte uma conta para começar."
              : "Nada encontrado ainda. Uma cobrança aparece aqui depois de três meses seguidos com valor parecido."}
          </p>
        )}
      </section>
    </section>
  );
}

export default Recurring;
