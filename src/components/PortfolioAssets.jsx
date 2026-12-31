import { useState } from "react";
import { classColors } from "../lib/portfolioColors";
import { formatDate, formatMoney, formatPercent, formatPrice, formatQuantity, getTone } from "../lib/portfolioFormat";
import { getAssetResult } from "../lib/portfolioPerformance";
import { targetSources } from "../lib/priceTargets";
import FixedIncomeSection from "./FixedIncomeSection";
import { Change } from "./PortfolioParts";

const sortBy = (items, order, getValue) => [...items].sort((first, second) => (order === "name"
  ? (first.ticker ?? first.name).localeCompare(second.ticker ?? second.name, "pt-BR")
  : getValue(second) - getValue(first)));

function PriceTargetForm({ position, goals, portfolioGoals, priceTargets, oldTarget, target }) {
  const [message, setMessage] = useState(null);

  async function submit(event) {
    event.preventDefault();
    const raw = new FormData(event.currentTarget).get("target");
    const error = await priceTargets.save(position.ticker, raw === "" ? null : Number(raw));
    if (!error && oldTarget != null) {
      const next = { ...goals, priceTargets: { ...goals.priceTargets } };
      delete next.priceTargets[position.id];
      await portfolioGoals.save(next);
    }
    setMessage({ error: Boolean(error), text: error ?? (raw === "" ? "Preço-alvo removido." : "Preço-alvo salvo na sua conta.") });
  }

  return <form className="asset-target" onSubmit={submit}>
    <label className="form-field">Preço-alvo (R$)<input defaultValue={target?.price ?? ""} key={target?.price ?? "vazio"} min="0.01" name="target" step="0.01" type="number" /></label>
    <button className="secondary-button" type="submit">Salvar preço-alvo</button>
    {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
  </form>;
}

function PositionRow({ position, dividends, goals, portfolioGoals, priceTargets, summary, today, onDelete, onOperation, onViewHistory }) {
  const hasPrice = position.currentPrice !== null;
  const result = getAssetResult(position, dividends, today);
  // Os alvos antigos ficavam só no navegador, pelo id do ativo.
  const oldTarget = goals.priceTargets?.[position.id];
  const target = priceTargets.items[position.ticker] ?? (oldTarget > 0 ? { price: oldTarget, source: "manual", date: null } : null);
  const value = position.currentValue ?? position.positionCost;

  return <details className="asset-row">
    <summary className="asset-line">
      <span className="asset-name"><i aria-hidden="true">{position.ticker.slice(0, 2)}</i><span><strong>{position.ticker}</strong><small>{position.name}</small></span></span>
      <span><small>Quantidade</small>{formatQuantity(position.totalQuantity)}</span>
      <span><small>Preço médio</small>{formatPrice(position.averagePrice)}</span>
      <span><small>Preço atual</small>{hasPrice ? formatPrice(position.currentPrice) : "Sem preço"}</span>
      <span><small>Variação</small><Change value={hasPrice && position.positionCost > 0 ? position.unrealizedResult / position.positionCost : null} /></span>
      <span><small>Rentabilidade</small><Change value={result.profitability} /></span>
      <span className="asset-balance"><small>{hasPrice ? "Saldo" : "Saldo pelo custo"}</small><strong>{formatMoney(value)}</strong></span>
      <span><small>% na carteira</small>{summary.currentValue > 0 ? formatPercent(value / summary.currentValue) : "—"}</span>
    </summary>
    <div className="asset-body">
      <dl className="asset-facts">
        <div><dt>Valor aplicado</dt><dd>{formatMoney(position.positionCost)}</dd></div>
        <div><dt>Resultado em aberto</dt><dd className={hasPrice ? getTone(position.unrealizedResult) : ""}>{hasPrice ? formatMoney(position.unrealizedResult) : "Falta o preço atual"}</dd></div>
        <div><dt>Resultado em vendas</dt><dd className={getTone(position.realizedResult)}>{formatMoney(position.realizedResult)}</dd></div>
        <div><dt>Proventos recebidos</dt><dd>{formatMoney(result.dividends)}</dd></div>
        <div><dt>Proventos de 12 meses sobre o custo</dt><dd>{formatPercent(result.yieldOnCost)}</dd></div>
        {target && <div><dt>Preço-alvo · {targetSources[target.source]}{target.date && ` em ${formatDate(target.date)}`}</dt><dd>{formatMoney(target.price)}</dd></div>}
        {target && hasPrice && <div><dt>Preço atual em relação ao alvo</dt><dd className={position.currentPrice > target.price ? "expense-text" : "income-text"}>{formatPercent(Math.abs(position.currentPrice / target.price - 1))} {position.currentPrice > target.price ? "acima" : "abaixo"}</dd></div>}
      </dl>
      <div className="asset-actions">
        <button className="portfolio-action portfolio-buy" onClick={() => onOperation(position, "buy")} type="button">+ Compra</button>
        <button className="portfolio-action portfolio-sell" onClick={() => onOperation(position, "sell")} type="button">Venda</button>
        <button className="portfolio-action asset-history" onClick={() => onViewHistory(position)} type="button">Ver lançamentos</button>
        <button className="portfolio-action portfolio-delete" onClick={() => onDelete(position)} type="button">Excluir</button>
      </div>
      <PriceTargetForm goals={goals} oldTarget={oldTarget} portfolioGoals={portfolioGoals} position={position} priceTargets={priceTargets} target={target} />
    </div>
  </details>;
}

/** Os ativos agrupados por classe. Cada grupo e cada ativo abre e fecha. */
export default function PortfolioAssets({ groups, summary, goals, onDeleteFixedIncome, onSaveFixedIncome, ...rowProps }) {
  const [order, setOrder] = useState("value");
  const visible = groups.filter((group) => group.count > 0);
  const [opened, setOpened] = useState(null);
  // Começa com o primeiro grupo aberto, para mostrar que os outros também abrem.
  const openKeys = opened ?? visible.slice(0, 1).map((group) => group.key);
  const allOpen = visible.every((group) => openKeys.includes(group.key));
  if (visible.length === 0) return null;

  return <section aria-labelledby="portfolio-assets-title" className="portfolio-assets">
    <div className="portfolio-panel-head">
      <h2 id="portfolio-assets-title">Meus ativos <small>({summary.count})</small></h2>
      <button className="text-button" onClick={() => setOpened(allOpen ? [] : visible.map((group) => group.key))} type="button">{allOpen ? "Fechar todos" : "Abrir todos"}</button>
      <select aria-label="Ordenar ativos" className="portfolio-select" onChange={(event) => setOrder(event.target.value)} value={order}>
        <option value="value">Maior saldo</option><option value="name">Nome</option>
      </select>
    </div>
    {visible.map((group) => {
      const isOpen = openKeys.includes(group.key);
      const target = goals.targets?.[group.key];
      return <section className="panel asset-group" key={group.key}>
        <button aria-expanded={isOpen} className="asset-group-head" onClick={() => setOpened(isOpen ? openKeys.filter((key) => key !== group.key) : [...openKeys, group.key])} type="button">
          <span className="asset-group-name"><i aria-hidden="true" style={{ background: classColors[group.key] }} /><strong>{group.label}</strong></span>
          <span><small>Ativos</small>{group.count}</span>
          <span><small>{group.hasMissingValues ? "Valor estimado" : "Valor total"}</small><strong>{formatMoney(group.currentValue)}</strong></span>
          <span><small>Variação</small><Change value={!group.hasMissingValues && group.cost > 0 ? group.openResult / group.cost : null} /></span>
          <span><small>% na carteira</small>{summary.currentValue > 0 ? formatPercent(group.currentValue / summary.currentValue) : "—"}{Number.isFinite(target) && <em> de {target.toLocaleString("pt-BR")}%</em>}</span>
          <span aria-hidden="true" className={`collapsible-chevron ${isOpen ? "open" : ""}`} />
        </button>
        {isOpen && <div className="asset-group-body">
          {group.positions.length > 0 && <>
            <div aria-hidden="true" className="asset-line asset-columns"><span>Ativo</span><span>Quantidade</span><span>Preço médio</span><span>Preço atual</span><span>Variação</span><span>Rentabilidade</span><span>Saldo</span><span>% na carteira</span></div>
            {sortBy(group.positions, order, (item) => item.currentValue ?? item.positionCost).map((position) => (
              <PositionRow goals={goals} key={position.id} position={position} summary={summary} {...rowProps} />
            ))}
          </>}
          {group.fixedIncomeInvestments.length > 0 && (
            <FixedIncomeSection
              headingId={`fixed-income-${group.key}`} investments={sortBy(group.fixedIncomeInvestments, order, (item) => item.currentAmount ?? item.amountInvested)}
              onDelete={onDeleteFixedIncome} onSave={onSaveFixedIncome} title={group.label} totalValue={summary.currentValue}
            />
          )}
          <p className="asset-group-total">Aplicado <strong>{formatMoney(group.cost)}</strong> · {group.hasMissingValues ? "resultado parcial" : "resultado em aberto"} <strong className={getTone(group.openResult)}>{group.openResult === null ? "indisponível" : formatMoney(group.openResult)}</strong>{group.realizedResult !== 0 && <> · em vendas <strong className={getTone(group.realizedResult)}>{formatMoney(group.realizedResult)}</strong></>}</p>
        </div>}
      </section>;
    })}
    <p className="portfolio-note">Variação compara o preço atual com o preço médio. Rentabilidade também conta vendas e proventos. Toque em um ativo para ver detalhes, comprar, vender ou definir o preço-alvo.</p>
  </section>;
}
