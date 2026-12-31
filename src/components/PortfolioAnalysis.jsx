import { useMemo, useState } from "react";
import { buildAnalysis, checkCompany, countChecks, getAssetReturns, getRisk } from "../lib/portfolioAnalysis";
import { formatMoney, formatPercent } from "../lib/portfolioFormat";
import { buildAverageHistory } from "../lib/portfolioMilestones";
import { getAssetResult } from "../lib/portfolioPerformance";
import { buildConcentration } from "../lib/portfolioPlanning";
import { targetSources } from "../lib/priceTargets";
import { useCompanies } from "../lib/useTickerData";
import CollapsibleSection from "./CollapsibleSection";
import { Change } from "./PortfolioParts";

const marks = { true: ["✓", "is-met", "Cumprido"], false: ["!", "is-open", "A observar"], null: ["–", "", "Sem dados"] };
const riskNotes = {
  Conservadora: "A maior parte está em renda fixa e Tesouro, que oscilam menos.",
  Moderada: "Uma parte relevante oscila com o mercado e outra está em renda fixa.",
  Arrojada: "A maior parte oscila com o mercado e pode cair bastante em pouco tempo.",
};

function CheckList({ checks }) {
  return <ul className="check-list">{checks.map(({ title, passed, detail }) => {
    const [mark, tone, label] = marks[passed];
    return <li key={title}><i aria-hidden="true" className={tone}>{mark}</i><div><strong>{title}<span className="visually-hidden">: {label}</span></strong><span>{detail}</span></div></li>;
  })}</ul>;
}

function Score({ title, checks, note }) {
  const { passed, total } = countChecks(checks);
  return <li><span>{title}</span><progress aria-label={title} max={total || 1} value={passed} /><b>{total > 0 ? `${passed} de ${total}` : note ?? "Sem dados"}</b></li>;
}

function RiskPanel({ risk }) {
  return <section className="panel">
    <div className="portfolio-panel-head"><h2>Risco da carteira</h2><span className="portfolio-pill is-paid">{risk.label}</span></div>
    <div className="risk-scale"><span>Renda fixa</span><span>Renda variável</span><div><i style={{ left: `${risk.variable * 100}%` }} /></div></div>
    <p className="portfolio-note"><strong>{formatPercent(risk.variable)} em renda variável.</strong> {riskNotes[risk.label]} Até 30% em renda variável é conservadora, até 60% é moderada e acima disso é arrojada. Mede só a divisão da carteira, não o seu perfil de investidor.</p>
  </section>;
}

function Highlights(props) {
  const [range, setRange] = useState("12");
  const { positions, fixedIncomeInvestments, assets, payments, today } = props;
  const returns = useMemo(() => getAssetReturns({ positions, fixedIncomeInvestments, assets, payments, today, range }),
    [positions, fixedIncomeInvestments, assets, payments, today, range]);
  // Com poucos ativos, metade vai para cada lado, para ninguém aparecer duas vezes.
  const size = Math.min(5, Math.ceil(returns.length / 2));
  const best = returns.slice(0, size);
  const worst = returns.slice(size).slice(-5).reverse();
  return <section className="panel">
    <div className="portfolio-panel-head"><h2>Destaques</h2>
      <select aria-label="Período dos destaques" className="portfolio-select" onChange={(event) => setRange(event.target.value)} value={range}>
        <option value="1">Este mês</option><option value="year">Este ano</option><option value="12">12 meses</option><option value="all">Desde a compra</option>
      </select>
    </div>
    {returns.length === 0 ? <p className="empty-message">Ainda não há histórico de preços para comparar.</p> : <div className="highlight-columns">
      {[["Melhores", best], ["Piores", worst]].map(([title, rows]) => rows.length > 0 && <div key={title}><h3>{title}</h3>
        <ul>{rows.map((row) => <li key={row.label}><span title={row.label}>{row.label}</span><Change value={row.value} /></li>)}</ul></div>)}
    </div>}
    <p className="portfolio-note">Inclui proventos. O que foi comprado há menos tempo conta desde a compra.</p>
  </section>;
}

function TargetPanel({ positions, priceTargets, goals }) {
  const rows = positions.flatMap((position) => {
    const old = goals.priceTargets?.[position.id];
    const target = priceTargets.items[position.ticker] ?? (old > 0 ? { price: old, source: "manual" } : null);
    if (!target || position.totalQuantity <= 0 || !(position.currentPrice > 0)) return [];
    return [{ ticker: position.ticker, price: position.currentPrice, target: target.price, source: targetSources[target.source], distance: target.price / position.currentPrice - 1 }];
  }).sort((first, second) => second.distance - first.distance);
  return <section className="panel">
    <div className="portfolio-panel-head"><h2>Distância do preço-alvo</h2></div>
    {rows.length === 0 ? <p className="empty-message">Nenhum preço-alvo salvo. Defina um em Resumo, abrindo o ativo, ou calcule em Ferramentas.</p> : <div className="portfolio-table-scroll is-tall"><table className="portfolio-return-table">
      <thead><tr><th scope="col">Ativo</th><th scope="col">Preço atual</th><th scope="col">Preço-alvo</th><th scope="col">Até o alvo</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.ticker}><th scope="row">{row.ticker}</th><td>{formatMoney(row.price)}</td><td title={row.source}>{formatMoney(row.target)}</td><td><Change value={row.distance} /></td></tr>)}</tbody>
    </table></div>}
    <p className="portfolio-note">Usa os alvos que você salvou. Não é previsão nem indicação de compra.</p>
  </section>;
}

export default function PortfolioAnalysis({ positions, groups, summary, goals, priceTargets, payments, income, performance, fixedIncomeInvestments, assets, benchmarkData, profileData, today }) {
  const [wantsCompanies, setWantsCompanies] = useState(false);
  const companyData = useCompanies(positions, wantsCompanies);
  const stocks = positions.filter((position) => position.totalQuantity > 0 && position.type === "Ações");
  const concentration = useMemo(() => buildConcentration(groups, summary), [groups, summary]);
  const areas = useMemo(() => (concentration.classes.length === 0 || !(summary.currentValue > 0) ? [] : buildAnalysis({
    groups, summary, concentration, targets: goals.targets ?? {}, profiles: profileData.items, payments, income, averages: buildAverageHistory(payments, today), goals, today,
    performance, series: benchmarkData.series, seriesFailed: benchmarkData.failed, positions,
    results: new Map(positions.map((position) => [position.id, getAssetResult(position, payments, today)])),
  })), [benchmarkData.failed, benchmarkData.series, concentration, goals, groups, income, payments, performance, positions, profileData.items, summary, today]);
  if (areas.length === 0) return <section className="panel"><h2>Saúde da carteira</h2><p className="empty-message">Nenhuma posição aberta para analisar.</p></section>;

  // Os números já guardados aparecem sem precisar consultar de novo.
  const hasCompanies = wantsCompanies || stocks.some((position) => companyData.items[position.ticker]);
  const companies = hasCompanies && !companyData.isLoading ? stocks.map((position) => checkCompany(position.ticker, companyData.items[position.ticker])) : [];
  const total = countChecks([...areas.flatMap((area) => area.checks), ...companies]);
  const risk = getRisk(groups, summary);

  return <>
    <div className="analysis-grid">
      <section className="panel">
        <div className="portfolio-panel-head"><h2>Saúde da carteira</h2><strong className="analysis-total">{total.passed} de {total.total}</strong></div>
        <ul className="score-list">
          {areas.map((area) => <Score checks={area.checks} key={area.key} title={area.title} />)}
          {stocks.length > 0 && <Score checks={companies} note={companyData.isLoading ? "Consultando…" : "Não consultado"} title="Qualidade das ações" />}
        </ul>
        <p className="portfolio-note">Quantos pontos a carteira cumpre. São regras gerais, iguais para todo mundo, e servem para você olhar com calma, não como recomendação.</p>
      </section>
      <RiskPanel risk={risk} />
      <Highlights assets={assets} fixedIncomeInvestments={fixedIncomeInvestments} payments={payments} positions={positions} today={today} />
      <TargetPanel goals={goals} positions={positions} priceTargets={priceTargets} />
    </div>
    {areas.map((area, index) => {
      const { passed, total: count } = countChecks(area.checks);
      return <CollapsibleSection defaultOpen={index === 0} key={area.key} meta={`${passed} de ${count}`} title={area.title}><CheckList checks={area.checks} /></CollapsibleSection>;
    })}
    {stocks.length > 0 && <CollapsibleSection defaultOpen description="Lucro, crescimento e retorno de cada empresa." title="Qualidade das ações">
      {companyData.isLoading ? <p className="portfolio-note" role="status">Consultando os balanços. Pode levar alguns segundos…</p>
        : companyData.failed ? <p className="portfolio-note" role="alert">Não foi possível consultar os balanços agora. <button className="text-button" onClick={companyData.retry} type="button">Tentar de novo</button></p>
          : companies.length > 0 ? <CheckList checks={companies} /> : <div className="company-start"><p>A consulta é feita só quando você pede e fica guardada por uma semana, para não pesar o app.</p><button className="secondary-button" onClick={() => setWantsCompanies(true)} type="button">Analisar minhas ações</button></div>}
      {!companyData.isLoading && companies.length > 0 && !wantsCompanies && <button className="secondary-button" onClick={() => setWantsCompanies(true)} type="button">Atualizar</button>}
      <p className="portfolio-note">ROE é quanto a empresa lucra sobre o próprio patrimônio. Os números são do Yahoo Finance e do Fundamentus.</p>
    </CollapsibleSection>}
  </>;
}
