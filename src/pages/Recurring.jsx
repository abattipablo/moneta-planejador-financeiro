import { useMemo } from "react";
import { findRecurring, formatDate, formatMoney, formatMonth } from "../lib/finance";
import { listInstallments } from "../lib/installments";

function Recurring({ accounts, onViewTransactions, transactions }) {
  const items = useMemo(() => findRecurring(transactions), [transactions]);
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  const installments = useMemo(() => listInstallments(accounts), [accounts]);
  const sumInstallments = (key) => installments.reduce((sum, item) => sum + item[key], 0);
  const hasInstallmentData = accounts.some((account) => account.bankInfo?.installments);
  const hasCard = accounts.some((account) => account.bankInfo && account.bankId);
  const increases = items.filter((item) => item.change > 0);

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Recorrências</h1>
          <p>Cobranças que se repetem todo mês e compras parceladas no cartão.</p>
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

      {hasCard && (
        <section className="panel recurring-panel">
          <div className="panel-title-row">
            <div>
              <h2>Compras parceladas</h2>
              {installments.length > 0 && (
                <p>{formatMoney(sumInstallments("amount"))} na fatura aberta · {formatMoney(sumInstallments("remaining"))} até quitar tudo</p>
              )}
            </div>
            <span>{installments.length} {installments.length === 1 ? "compra" : "compras"}</span>
          </div>
          {installments.map((item) => (
            <article className="recurring-row installment-row" key={item.key}>
              <div>
                <strong>{item.name}</strong>
                <span>{item.cardName}</span>
              </div>
              <div>
                <strong>Parcela {item.number} de {item.count}</strong>
                <span>{item.number === item.count ? "Última parcela" : item.lastMonth ? `Termina em ${formatMonth(item.lastMonth)}` : `Faltam ${item.count - item.number} depois desta`}</span>
              </div>
              <div>
                <strong>{formatMoney(item.amount)}</strong>
                <span>Valor da parcela</span>
              </div>
              <div>
                <strong>{formatMoney(item.total)}</strong>
                <span>Total da compra</span>
              </div>
            </article>
          ))}
          {installments.length === 0 && (
            <p className="empty-message">
              {hasInstallmentData
                ? "Nenhuma compra parcelada na fatura aberta."
                : "Toque em Atualizar gastos, na Visão Geral, para buscar suas compras parceladas."}
            </p>
          )}
        </section>
      )}
    </section>
  );
}

export default Recurring;
