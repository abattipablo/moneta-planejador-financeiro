import { useState } from "react";
import { formatDate, formatMoney, formatMonth, formatPrice, formatQuantity } from "../lib/portfolioFormat";
import { ColumnChart } from "./PortfolioCharts";
import { ClassSelect, Segmented } from "./PortfolioParts";

/** Compras e vendas por mês. Sem limite, porque respeita as datas escolhidas. */
function sumByMonth(operations) {
  const months = new Map();
  for (const operation of operations) {
    const key = operation.operationDate.slice(0, 7);
    const month = months.get(key) ?? { key, buy: 0, sell: 0 };
    month[operation.operationType] += operation.quantity * operation.unitPrice;
    months.set(key, month);
  }
  return [...months.values()].sort((first, second) => first.key.localeCompare(second.key));
}

export default function PortfolioOperations({ operations, positionById, groups, isInClass, assetId, onAssetChange, onEdit, onDelete, onOpenArea }) {
  const [type, setType] = useState("all");
  const [classKey, setClassKey] = useState("all");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [limit, setLimit] = useState(30);
  const visible = operations.filter((operation) => (!assetId || operation.investmentId === assetId)
    && (type === "all" || operation.operationType === type)
    && (classKey === "all" || isInClass(positionById.get(operation.investmentId), classKey))
    && (!start || operation.operationDate >= start) && (!end || operation.operationDate <= end));
  const months = sumByMonth(visible);
  const total = (kind) => months.reduce((sum, month) => sum + month[kind], 0);

  return <>
    <div className="portfolio-toolbar">
      <Segmented label="Operação" onChange={setType} options={[["all", "Todas"], ["buy", "Compras"], ["sell", "Vendas"]]} value={type} />
      <ClassSelect groups={groups.filter((group) => group.positions.length > 0 || group.realizedResult !== 0)} onChange={setClassKey} value={classKey} />
      <select aria-label="Ativo" className="portfolio-select" onChange={(event) => onAssetChange(event.target.value)} value={assetId}>
        <option value="">Todos os ativos</option>
        {[...positionById.values()].map((position) => <option key={position.id} value={position.id}>{position.ticker} · {position.name}</option>)}
      </select>
      <label className="portfolio-date">De<input onChange={(event) => setStart(event.target.value)} type="date" value={start} /></label>
      <label className="portfolio-date">Até<input onChange={(event) => setEnd(event.target.value)} type="date" value={end} /></label>
    </div>
    {start && end && start > end && <p className="data-error" role="alert">A data inicial deve ser anterior ou igual à final.</p>}
    <section aria-label="Resumo dos lançamentos" className="portfolio-tiles">
      <article><span>Total comprado</span><strong>{formatMoney(total("buy"))}</strong></article>
      <article><span>Total vendido</span><strong>{formatMoney(total("sell"))}</strong></article>
      <article><span>Operações</span><strong>{visible.length}</strong></article>
    </section>
    {months.length > 0 && <section className="panel">
      <div className="portfolio-panel-head"><h2>Compras e vendas por mês</h2></div>
      <ColumnChart caption="Compras e vendas por mês" isGrouped labels={months.map((month) => formatMonth(month.key))} series={[
        { key: "buy", label: "Compras", color: "var(--chart-applied)", values: months.map((month) => month.buy) },
        { key: "sell", label: "Vendas", color: "var(--chart-received)", values: months.map((month) => month.sell) },
      ]} />
      <p className="portfolio-note">Valores sem taxas. Só aparecem os meses com operação.</p>
    </section>}
    <section className="panel">
      <div className="portfolio-panel-head"><h2>Meus lançamentos</h2></div>
      {visible.length === 0 ? <p className="empty-message">Nenhuma compra ou venda para mostrar.</p> : <ul className="operation-list">
        <li aria-hidden="true" className="operation-head"><span>Ativo</span><span>Operação</span><span>Data</span><span>Quantidade</span><span>Preço</span><span>Total</span><span /></li>
        {visible.slice(0, limit).map((operation) => {
          const position = positionById.get(operation.investmentId);
          const isSale = operation.operationType === "sell";
          return <li key={operation.id}>
            <span className="operation-asset"><strong>{position?.ticker}</strong><small>{position?.name}</small></span>
            <span><i className={isSale ? "portfolio-pill is-sale" : "portfolio-pill is-paid"}>{isSale ? "Venda" : "Compra"}</i></span>
            <span>{formatDate(operation.operationDate)}</span>
            <span><small>Quantidade</small>{formatQuantity(operation.quantity)}</span>
            <span><small>Preço</small>{formatPrice(operation.unitPrice)}</span>
            <strong className="operation-total">{formatMoney(operation.quantity * operation.unitPrice)}</strong>
            <span className="operation-actions"><button className="edit-button" onClick={() => onEdit(operation)} type="button">Editar</button><button className="delete-button" onClick={() => onDelete(operation)} type="button">Excluir</button></span>
          </li>;
        })}
      </ul>}
      {visible.length > limit && <button className="secondary-button show-more" onClick={() => setLimit((current) => current + 60)} type="button">Mostrar mais ({visible.length - limit})</button>}
      <p className="portfolio-note">A renda fixa é editada na lista de ativos, no Resumo. Veja também: <button className="text-button" onClick={() => onOpenArea("dividends")} type="button">proventos</button> · <button className="text-button" onClick={() => onOpenArea("wealth")} type="button">aportes e retiradas</button></p>
    </section>
  </>;
}
