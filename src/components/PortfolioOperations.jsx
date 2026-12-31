import { useState } from "react";
import { getBondName } from "../lib/bondName";
import { getVariableClass } from "../lib/investmentPortfolio";
import { classColors, classNames } from "../lib/portfolioColors";
import { formatDate, formatMoney, formatMonth, formatPrice, formatQuantity } from "../lib/portfolioFormat";
import FixedIncomeSection from "./FixedIncomeSection";
import { ColumnChart } from "./PortfolioCharts";
import { Segmented } from "./PortfolioParts";

const pageSize = 30;
const normalize = (text) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const classOrder = Object.keys(classNames);

/** Compras e vendas por mês. Sem limite, porque respeita as datas escolhidas. */
function sumByMonth(entries) {
  const months = new Map();
  for (const { date, kind, amount } of entries) {
    const key = date.slice(0, 7);
    const month = months.get(key) ?? { key, buy: 0, sell: 0 };
    month[kind] += amount;
    months.set(key, month);
  }
  return [...months.values()].sort((first, second) => first.key.localeCompare(second.key));
}

function OperationRow({ operation, position, onEdit, onDelete }) {
  const isSale = operation.operationType === "sell";
  return <li>
    <span className="operation-asset"><strong>{position?.ticker}</strong><small>{position?.name}</small></span>
    <span><i className={isSale ? "portfolio-pill is-sale" : "portfolio-pill is-paid"}>{isSale ? "Venda" : "Compra"}</i></span>
    <span>{formatDate(operation.operationDate)}</span>
    <span><small>Quantidade</small>{formatQuantity(operation.quantity)}</span>
    <span><small>Preço</small>{formatPrice(operation.unitPrice)}</span>
    <strong className="operation-total">{formatMoney(operation.quantity * operation.unitPrice)}</strong>
    <span className="operation-actions"><button className="edit-button" onClick={() => onEdit(operation)} type="button">Editar</button><button className="delete-button" onClick={() => onDelete(operation)} type="button">Excluir</button></span>
  </li>;
}

function OperationGroup({ group, isOpen, onToggle, positionById, totalValue, onEdit, onDelete, onDeleteFixedIncome, onSaveFixedIncome }) {
  const [limit, setLimit] = useState(pageSize);
  const { key, label, entries } = group;
  const total = (kind) => entries.reduce((sum, entry) => (entry.kind === kind ? sum + entry.amount : sum), 0);
  const fixed = entries.filter((entry) => entry.investment);
  const operations = entries.filter((entry) => entry.operation);
  return <section className="panel asset-group">
    <button aria-expanded={isOpen} className="asset-group-head" onClick={onToggle} type="button">
      <span className="asset-group-name"><i aria-hidden="true" style={{ background: classColors[key] }} /><strong>{label}</strong></span>
      <span><small>Lançamentos</small>{entries.length}</span>
      <span><small>Comprado</small><strong>{formatMoney(total("buy"))}</strong></span>
      <span><small>Vendido</small>{formatMoney(total("sell"))}</span>
      <span><small>Último</small>{formatDate(entries[0].date)}</span>
      <span aria-hidden="true" className={`collapsible-chevron ${isOpen ? "open" : ""}`} />
    </button>
    {isOpen && <div className="asset-group-body">
      {fixed.length > 0 && <FixedIncomeSection
        headingId={`fixed-operations-${key}`} investments={fixed.map((entry) => entry.investment)} onDelete={onDeleteFixedIncome} onSave={onSaveFixedIncome} title={label} totalValue={totalValue}
      />}
      {operations.length > 0 && <ul className="operation-list">
        <li aria-hidden="true" className="operation-head"><span>Ativo</span><span>Operação</span><span>Data</span><span>Quantidade</span><span>Preço</span><span>Total</span><span /></li>
        {operations.slice(0, limit).map(({ operation }) => <OperationRow key={operation.id} onDelete={onDelete} onEdit={onEdit} operation={operation} position={positionById.get(operation.investmentId)} />)}
      </ul>}
      {operations.length > limit && <button className="secondary-button show-more" onClick={() => setLimit((current) => current + pageSize * 2)} type="button">Mostrar mais ({operations.length - limit})</button>}
    </div>}
  </section>;
}

/** Todos os lançamentos por tipo de ativo. `query` fica na página, para o botão "Ver lançamentos" já abrir filtrado. */
export default function PortfolioOperations({ operations, groups, positionById, query, onQueryChange, summary, onOpenArea, ...actions }) {
  const [type, setType] = useState("all");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  // Guarda só os grupos em que a pessoa mexeu. Os outros seguem a regra: abertos na busca, e o primeiro fora dela.
  const [toggled, setToggled] = useState({});
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const isFiltered = words.length > 0 || start !== "" || end !== "" || type !== "all";

  const entries = [
    ...operations.map((operation) => {
      const position = positionById.get(operation.investmentId);
      return { classKey: getVariableClass(position?.type), date: operation.operationDate, kind: operation.operationType, amount: operation.quantity * operation.unitPrice, text: `${position?.ticker} ${position?.name}`, operation };
    }),
    ...groups.flatMap((group) => group.fixedIncomeInvestments.map((investment) => (
      { classKey: group.key, date: investment.purchaseDate, kind: "buy", amount: investment.amountInvested, text: `${getBondName(investment)} ${investment.name} ${investment.issuer} ${investment.category}`, investment }
    ))),
  ].filter((entry) => {
    const text = normalize(`${entry.text} ${classNames[entry.classKey]} ${formatDate(entry.date)}`);
    return (type === "all" || entry.kind === type) && (!start || entry.date >= start) && (!end || entry.date <= end) && words.every((word) => text.includes(word));
  }).sort((first, second) => second.date.localeCompare(first.date));
  const visible = classOrder.map((key) => ({ key, label: classNames[key], entries: entries.filter((entry) => entry.classKey === key) })).filter((group) => group.entries.length > 0);
  const isOpen = (key) => toggled[key] ?? (isFiltered || key === visible[0].key);
  const allOpen = visible.every((group) => isOpen(group.key));
  const months = sumByMonth(entries);
  const total = (kind) => months.reduce((sum, month) => sum + month[kind], 0);

  function changeFilter(change) {
    change();
    setToggled({});
  }

  return <>
    <div className="portfolio-toolbar">
      <input aria-label="Buscar lançamento" className="portfolio-search" onChange={(event) => changeFilter(() => onQueryChange(event.target.value))} placeholder="Buscar por código, nome ou data" type="search" value={query} />
      <Segmented label="Operação" onChange={(value) => changeFilter(() => setType(value))} options={[["all", "Todas"], ["buy", "Compras"], ["sell", "Vendas"]]} value={type} />
      <label className="portfolio-date">De<input onChange={(event) => changeFilter(() => setStart(event.target.value))} type="date" value={start} /></label>
      <label className="portfolio-date">Até<input onChange={(event) => changeFilter(() => setEnd(event.target.value))} type="date" value={end} /></label>
      {isFiltered && <button className="text-button" onClick={() => changeFilter(() => { onQueryChange(""); setType("all"); setStart(""); setEnd(""); })} type="button">Limpar</button>}
    </div>
    {start && end && start > end && <p className="data-error" role="alert">A data inicial deve ser anterior ou igual à final.</p>}
    <section aria-label="Resumo dos lançamentos" className="portfolio-tiles">
      <article><span>Total comprado</span><strong>{formatMoney(total("buy"))}</strong></article>
      <article><span>Total vendido</span><strong>{formatMoney(total("sell"))}</strong></article>
      <article><span>Lançamentos</span><strong>{entries.length}</strong></article>
    </section>
    {months.length > 0 && <section className="panel">
      <div className="portfolio-panel-head"><h2>Compras e vendas por mês</h2></div>
      <ColumnChart caption="Compras e vendas por mês" isGrouped labels={months.map((month) => formatMonth(month.key))} series={[
        { key: "buy", label: "Compras", color: "var(--chart-applied)", values: months.map((month) => month.buy) },
        { key: "sell", label: "Vendas", color: "var(--chart-received)", values: months.map((month) => month.sell) },
      ]} />
      <p className="portfolio-note">Valores sem taxas, com as aplicações de renda fixa. Só aparecem os meses com lançamento.</p>
    </section>}
    <section aria-labelledby="portfolio-operations-title" className="portfolio-assets">
      <div className="portfolio-panel-head">
        <h2 id="portfolio-operations-title">Meus lançamentos <small>({entries.length})</small></h2>
        {visible.length > 0 && <button className="text-button" onClick={() => setToggled(Object.fromEntries(visible.map((group) => [group.key, !allOpen])))} type="button">{allOpen ? "Fechar todos" : "Abrir todos"}</button>}
      </div>
      {visible.length === 0 && <section className="panel"><p className="empty-message">{isFiltered ? "Nenhum lançamento encontrado com essa busca." : "Nenhuma compra ou venda para mostrar."}</p></section>}
      {visible.map((group) => <OperationGroup
        group={group} isOpen={isOpen(group.key)} key={group.key} onToggle={() => setToggled({ ...toggled, [group.key]: !isOpen(group.key) })}
        positionById={positionById} totalValue={summary.currentValue} {...actions}
      />)}
      <p className="portfolio-note">Veja também: <button className="text-button" onClick={() => onOpenArea("dividends")} type="button">proventos</button> · <button className="text-button" onClick={() => onOpenArea("wealth")} type="button">aportes e retiradas</button></p>
    </section>
  </>;
}
