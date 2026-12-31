import { useMemo } from "react";
import { buildDividends } from "../lib/dividendForecast";
import { formatDate, formatMoney } from "../lib/finance";
import { forecastMonth } from "../lib/monthForecast";
import { usePortfolioHistory } from "../lib/usePortfolioHistory";

function MonthForecast({ accounts, investmentOperations, investments, marketAssets, today, transactions, userId }) {
  const history = usePortfolioHistory(userId);
  const forecast = useMemo(() => forecastMonth({
    accounts, transactions, today,
    dividends: buildDividends({ investments, operations: investmentOperations, assets: marketAssets, payments: history.data.payments, today }),
  }), [accounts, history.data.payments, investmentOperations, investments, marketAssets, today, transactions]);
  const { accountTotal, balance, daysLeft, end, lines, total } = forecast;

  const hasLaterBills = accountTotal !== total;

  if (accounts.length === 0) return null;
  return (
    <section aria-label="Previsão do mês" className="panel month-forecast">
      <div className="tool-result">
        <span>Deve sobrar em {formatDate(end, { day: "numeric", month: "long" })}{hasLaterBills && ", já tirando as faturas"}</span>
        <strong className={total < 0 ? "expense-text" : undefined}>{formatMoney(total)}</strong>
        <p>{daysLeft === 0 ? "Hoje é o último dia do mês." : `Estimativa para ${daysLeft === 1 ? "o dia que falta" : `os ${daysLeft} dias que faltam`}, sem contar novos aportes. Pode mudar com gastos fora do comum.`}</p>
        {hasLaterBills && <p>Na conta, o saldo nesse dia deve ser de {formatMoney(accountTotal)}. Uma parte já está comprometida com as faturas do cartão.</p>}
        {total < 0 && <p className="expense-text">{accountTotal < 0 ? "Do jeito que está, falta dinheiro para fechar o mês." : "O saldo não cobre as faturas, sem contar o que ainda entrar no mês que vem."}</p>}
      </div>
      <div className="forecast-lines">
        <div><span>Saldo nas contas hoje</span><strong>{formatMoney(balance)}</strong></div>
        {lines.map((line) => {
          const value = <strong className={line.amount < 0 ? "expense-text" : "income-text"}>{line.amount < 0 ? "− " : "+ "}{formatMoney(Math.abs(line.amount))}</strong>;
          return line.items.length > 0 ? (
            <details key={line.key}>
              <summary><span>{line.label}</span>{value}</summary>
              <ul>
                {line.items.map((item) => (
                  <li key={item.key}><span>{formatDate(item.date, { day: "2-digit", month: "2-digit" })} · {item.name}</span><span>{formatMoney(item.amount)}</span></li>
                ))}
              </ul>
            </details>
          ) : <div key={line.key}><span>{line.label}<small>Pela média dos últimos meses</small></span>{value}</div>;
        })}
      </div>
    </section>
  );
}

export default MonthForecast;
