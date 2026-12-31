import { useMemo, useState } from "react";
import { simulateContribution } from "../lib/portfolioPlanning";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const percentage = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const quantityFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 });
const points = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2, signDisplay: "exceptZero" });

function formatShare(value) {
  return value === null ? "—" : percentage.format(value);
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
  );
}
