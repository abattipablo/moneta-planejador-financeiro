import { countsInBudget, formatDate, formatMoney } from "../lib/finance";

const methods = { pix: "Pix", debit: "Débito", credit: "Crédito", boleto: "Boleto", transfer: "Transferência" };
const valueClasses = { income: "income-text", investment: "investment-text", expense: "expense-text" };

function TransactionItem({ accountName, children, showDate = true, transaction }) {
  const counts = countsInBudget(transaction);
  const details = [
    transaction.category,
    showDate && formatDate(transaction.date),
    accountName ?? "Sem conta",
    methods[transaction.method],
    transaction.isPending && "Pendente no banco",
    transaction.ignored && "Fora do orçamento",
  ].filter(Boolean);

  return (
    <article className={`transaction-item ${counts ? "" : "is-muted"}`}>
      <span aria-hidden="true" className="transaction-avatar">
        {(transaction.counterpart || transaction.description).trim().charAt(0).toUpperCase()}
      </span>
      <div className="transaction-main">
        <strong>{transaction.description}</strong>
        <span>{details.join(" · ")}</span>
      </div>
      <strong className={`transaction-value ${counts ? valueClasses[transaction.type] : ""}`}>
        {transaction.type === "income" ? "+ " : "− "}{formatMoney(transaction.value)}
      </strong>
      {children && <div className="transaction-buttons">{children}</div>}
    </article>
  );
}

export default TransactionItem;
