import { useMemo, useState } from "react";
import { classNames } from "../lib/portfolioColors";
import { buildConcentration, simulateContribution } from "../lib/portfolioPlanning";
import { PortfolioIcon } from "./PortfolioParts";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const percentage = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const quantityFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 });
const points = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2, signDisplay: "exceptZero" });

function formatShare(value) {
  return value === null ? "—" : percentage.format(value);
}

/** Fatos sobre a divisão da carteira, sem dizer o que comprar ou vender. */
function getFacts({ assets, classes }, summary, targets) {
  const [biggestClass] = classes;
  const top = assets.slice(0, 3);
  const facts = [
    [`${formatShare(biggestClass.share)} da carteira está em ${biggestClass.label}`, classes.length === 1 ? "É o único tipo de ativo da carteira." : `O restante está dividido em ${classes.length - 1} ${classes.length === 2 ? "outro tipo" : "outros tipos"} de ativo.`],
    [`${assets[0].label} é o maior ativo, com ${formatShare(assets[0].share)}`, `Vale ${currency.format(assets[0].value)}${assets[0].estimated ? ", calculado pelo custo" : ""}.`],
  ];
  if (top.length === 3 && assets.length > 3) facts.push([`Os 3 maiores ativos somam ${formatShare(top.reduce((total, item) => total + item.share, 0))}`, `${top.map((item) => item.label).join(", ")}. A carteira tem ${assets.length} ativos.`]);
  const distances = Object.entries(targets).map(([key, target]) => ({ label: classNames[key], difference: (classes.find((item) => item.key === key)?.share ?? 0) * 100 - target }))
    .sort((first, second) => Math.abs(second.difference) - Math.abs(first.difference));
  if (distances.length > 0 && Math.abs(distances[0].difference) >= 0.01) {
    const [{ label, difference }] = distances;
    facts.push([`Tipo mais distante da sua meta: ${label}`, `Está ${points.format(Math.abs(difference)).replace("+", "")} p.p. ${difference > 0 ? "acima" : "abaixo"} do ideal que você definiu em Metas.`]);
  }
  if (summary.hasMissingValues) facts.push(["Alguns valores são estimados", "Ativos sem preço atual ou saldo informado entram pelo custo."]);
  return facts;
}

function SimulationResults({ result, position }) {
  if (result.error) return <p className="form-error" role="alert">{result.error}</p>;

  return (
    <section aria-label="Resultado da simulação" aria-live="polite">
      <div className="portfolio-tiles">
        <article><span>Valor da compra com taxas</span><strong>{currency.format(result.amount)}</strong>{result.remaining !== null && <small>Sobra: {currency.format(result.remaining)}</small>}</article>
        <article><span>Novo preço médio</span><strong>{currency.format(result.averagePrice)}</strong><small>Antes: {currency.format(position.averagePrice)} · {quantityFormatter.format(result.quantity)} unidades após a compra</small></article>
        <article><span>Participação do ativo simulada</span><strong>{formatShare(result.nextShare)}</strong><small>Antes: {formatShare(result.currentShare)}</small></article>
      </div>
      <div className="portfolio-table-scroll">
        <table className="portfolio-return-table" aria-label="Alocação simulada por classe">
          <thead><tr><th scope="col">Classe</th><th scope="col">Atual</th><th scope="col">Simulada</th><th scope="col">Meta</th><th scope="col">Desvio da meta</th></tr></thead>
          <tbody>
            {result.distribution.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                <td>{formatShare(row.currentShare)}</td>
                <td>{formatShare(row.nextShare)}</td>
                <td>{formatShare(row.target)}</td>
                <td>{row.target !== null && row.nextShare !== null ? `${points.format((row.nextShare - row.target) * 100)} p.p.` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {result.estimated && <p>As posições sem valor atual usam o custo como estimativa. {result.usesPaidPrice && "O preço informado é usado para avaliar as novas unidades sem cotação."}</p>}
    </section>
  );
}

export default function PortfolioPlanning({ positions, groups, summary, targets = {} }) {
  const openPositions = useMemo(() => positions.filter((position) => position.totalQuantity > 0), [positions]);
  const concentration = useMemo(() => buildConcentration(groups, summary), [groups, summary]);
  const [assetId, setAssetId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [fees, setFees] = useState("");
  const [budget, setBudget] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const position = openPositions.find((item) => String(item.id) === assetId);
  const result = submitted ? simulateContribution({
    position, groups, summary, targets,
    quantity: Number(quantity), unitPrice: Number(unitPrice), fees: Number(fees),
    budget: budget === "" ? null : Number(budget),
  }) : null;

  function changeAsset(event) {
    const selected = openPositions.find((item) => String(item.id) === event.target.value);
    setAssetId(event.target.value);
    setUnitPrice(selected?.currentPrice?.toFixed(2) ?? "");
    setSubmitted(false);
  }

  return (
    <>
      <section className="panel" aria-labelledby="portfolio-concentration-title">
        <div className="portfolio-panel-head"><h2 id="portfolio-concentration-title">Diversificação do patrimônio</h2></div>
        {concentration.assets.length > 0 && summary.currentValue > 0 ? <ul className="portfolio-facts">{getFacts(concentration, summary, targets).map(([title, text]) => (
          <li key={title}><PortfolioIcon name="analysis" /><div><strong>{title}</strong><span>{text}</span></div></li>
        ))}</ul> : <p className="empty-message">Nenhuma posição aberta para analisar.</p>}
      </section>

      <section className="panel" aria-labelledby="portfolio-simulation-title">
        <h2 id="portfolio-simulation-title">Simulador de aportes</h2>
        <p>Simule uma compra em um ativo da carteira sem registrar a operação. A distribuição simulada usa a última cotação disponível.</p>
        {openPositions.length ? (
          <>
            <form className="portfolio-record-form" onSubmit={(event) => { event.preventDefault(); setSubmitted(true); }}>
              <label className="form-field">Ativo
                <select required value={assetId} onChange={changeAsset}>
                  <option value="">Selecione um ativo</option>
                  {openPositions.map((item) => <option key={item.id} value={String(item.id)}>{item.ticker} · {item.name}</option>)}
                </select>
              </label>
              <label className="form-field">Quantidade
                <input type="number" required min="0.00000001" step="0.00000001" value={quantity} onChange={(event) => { setQuantity(event.target.value); setSubmitted(false); }} />
              </label>
              <label className="form-field">Preço pago por unidade (R$)
                <input type="number" required min="0.01" step="0.01" value={unitPrice} onChange={(event) => { setUnitPrice(event.target.value); setSubmitted(false); }} />
              </label>
              <label className="form-field">Taxas (R$, opcional)
                <input type="number" min="0" step="0.01" value={fees} onChange={(event) => { setFees(event.target.value); setSubmitted(false); }} />
              </label>
              <label className="form-field">Valor disponível (R$, opcional)
                <input type="number" min="0.01" step="0.01" value={budget} onChange={(event) => { setBudget(event.target.value); setSubmitted(false); }} />
              </label>
              <div className="portfolio-record-actions"><button className="primary-button" type="submit">Simular compra</button></div>
            </form>
            {result && <SimulationResults result={result} position={position} />}
          </>
        ) : <p className="empty-message">Cadastre uma posição de renda variável para simular uma compra.</p>}
      </section>
    </>
  );
}
