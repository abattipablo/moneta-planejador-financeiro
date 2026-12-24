import { useState } from "react";
import { formatMoney, getToday } from "../lib/finance";
import { describeSource, loadAsset } from "../lib/assetSnapshots";
import { discountProfits, getAveragePayout, getExpectedBalance, getExpectedGrowth, getGrowthPath, getTerminalGrowth, getYearlyPayouts } from "../lib/valuation";
import AssetLookup from "./AssetLookup";
import NumberInput from "./NumberInput";
import SaveTarget from "./SaveTarget";

const short = new Intl.NumberFormat("pt-BR", { notation: "compact", minimumFractionDigits: 1, maximumFractionDigits: 2 });
const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (value) => `${decimal.format(value)}%`;
const shortMoney = (value) => `${value < 0 ? "-" : ""}R$\u00a0${short.format(Math.abs(value))}`;
const isFilled = (text) => text !== "" && text !== "-";
const toText = (value, digits = 2) => (value === null || value === undefined ? "" : String(Number(value.toFixed(digits))));

/** Valores que a busca preenche. O que a pessoa digita por cima tem prioridade. */
function readCompany(asset, company) {
  const last = company.years.at(-1);
  const profit = company.trailingProfit ?? last.profit;
  return {
    ticker: asset.ticker, name: asset.name, years: company.years, currency: company.currency, unit: company.unit,
    treasuryShares: company.treasuryShares, trailingProfit: company.trailingProfit,
    recentProfit: profit, equity: company.equity, equityDate: company.equityDate, source: company.source,
    payouts: getYearlyPayouts(company.years.slice(-5), asset.dividends),
    fields: {
      price: toText(asset.price), shares: toText(company.shares, 0), profit: toText(last.profit, 0),
      payout: toText(getAveragePayout(company.years, asset.dividends)),
      roe: company.equity > 0 ? toText(profit / company.equity * 100) : "",
    },
  };
}

function StockCashFlow({ investments, priceTargets }) {
  const [company, setCompany] = useState(null);
  const [typed, setTyped] = useState({});
  const [typedGrowths, setTypedGrowths] = useState({});
  const [count, setCount] = useState(5);

  async function handleSearch(ticker, force) {
    const found = await loadAsset(ticker, "Ações", { force, withCompany: true });
    const data = found.company;
    setCompany(readCompany(found.asset, data));
    setTyped((current) => (current.discount === undefined ? {} : { discount: current.discount }));
    setTypedGrowths({});
    if (data.hasUnknownUnit) return `${ticker} encontrada. Informe a quantidade de ações: este código pode juntar mais de uma.`;
    return describeSource(found);
  }

  const defaults = { price: "", shares: "", profit: "", payout: "", roe: "", discount: "13.5", ...company?.fields };
  const read = (key) => typed[key] ?? defaults[key];
  const change = (key) => (value) => {
    setTyped((current) => ({ ...current, [key]: value }));
    // O caminho ano a ano parte destas premissas, então ele é refeito quando elas mudam.
    if (["payout", "roe", "growth"].includes(key)) setTypedGrowths({});
  };
  const canEstimate = isFilled(read("roe")) && isFilled(read("payout"));
  const growthText = typed.growth ?? (canEstimate ? String(getExpectedGrowth(Number(read("roe")), Number(read("payout")))) : "");
  const path = getGrowthPath(Number(growthText || 0), count);
  const growthTexts = path.map((value, index) => typedGrowths[index] ?? String(value));
  const growths = growthTexts.map((text) => (isFilled(text) ? Number(text) : 0));
  const terminalText = typed.terminal ?? String(getTerminalGrowth(growths));

  const lastYear = company?.years.at(-1).year ?? Number(getToday().slice(0, 4)) - 1;
  const [price, shares, lastProfit, discount, terminalGrowth] = [read("price"), read("shares"), read("profit"), read("discount"), terminalText].map(Number);
  const missing = [
    !isFilled(read("profit")) && `lucro base para ${lastYear + 1}`, !(shares > 0) && "quantidade de ações",
    !isFilled(growthText) && "crescimento esperado", !(discount > 0) && "taxa de desconto",
  ].filter(Boolean);
  const problem = missing.length > 0 ? `Busque uma ação ou preencha: ${missing.join(", ")}.`
    : lastProfit <= 0 ? "A empresa teve prejuízo no último ano, e este método só funciona com lucro. Informe um lucro que você considere normal."
      : discount <= terminalGrowth ? "A taxa de desconto precisa ser maior que o crescimento depois do último ano." : null;
  const result = problem ? null : discountProfits({ lastYear, lastProfit, growths, discount, terminalGrowth, shares });
  const gap = result && price > 0 ? (result.price / price - 1) * 100 : null;
  const totalShares = shares + (company?.treasuryShares ?? 0);
  const history = company?.years.slice(-count) ?? [];

  const field = (key, label, { hint, ...props }) => (
    <label className="form-field" htmlFor={`cashflow-${key}`}>
      {label}
      <NumberInput id={`cashflow-${key}`} onChange={change(key)} value={read(key) ?? ""} {...props} />
      {hint && <small>{hint}</small>}
    </label>
  );

  return (
    <>
      <section className="panel tool-search">
        <AssetLookup investments={investments} onSearch={handleSearch} type="Ações" />
      </section>

      {company && (
        <section aria-label={`Dados de ${company.ticker}`} className="tool-facts">
          <article><span>Preço de {company.ticker}</span><strong>{price > 0 ? formatMoney(price) : "—"}</strong></article>
          <article><span>Total de ações</span><strong>{shares > 0 ? short.format(totalShares) : "—"}</strong></article>
          <article><span>Valor de mercado</span><strong>{price > 0 && shares > 0 ? shortMoney(price * totalShares) : "—"}</strong></article>
          <article><span>Payout médio</span><strong>{isFilled(read("payout")) ? percent(Number(read("payout"))) : "—"}</strong></article>
          <article><span>ROE</span><strong>{isFilled(read("roe")) ? percent(Number(read("roe"))) : "—"}</strong></article>
        </section>
      )}

      {company && (
        <details className="panel tool-steps company-source">
          <summary>De onde vêm o ROE e o payout de {company.ticker}</summary>
          <ol>
            <li>{company.equity > 0
              ? <>ROE: lucro {company.trailingProfit === null ? "do último ano" : "dos últimos 12 meses"} ({shortMoney(company.recentProfit)}) ÷ patrimônio{company.equityDate && ` de ${company.equityDate.slice(5, 7)}/${company.equityDate.slice(0, 4)}`} ({shortMoney(company.equity)}) = {percent(company.recentProfit / company.equity * 100)}.</>
              : "ROE: não calculado, porque não encontrei um patrimônio positivo."}</li>
            <li>Payout: parte do lucro paga em proventos. {company.payouts.map((item) => `${item.year}: ${item.payout === null ? "sem dado" : percent(item.payout)}`).join(" · ")}. {isFilled(company.fields.payout) && `Média: ${percent(Number(company.fields.payout))}.`}</li>
            {company.payouts.some((item) => item.payout > 100) && <li>Ano acima de 100% teve pagamento extraordinário, com lucro de anos anteriores. Na média ele conta como 100%, para não distorcer a projeção.</li>}
            {company.equityDate && company.equityDate < getExpectedBalance(getToday()) && <li className="expense-text">Já deve existir um balanço mais novo que este. Confira o ROE em outro site e, se precisar, mude nas premissas.</li>}
            <li>Fonte: {company.source ?? "Yahoo Finance"}, com os balanços publicados pela empresa. Outros sites podem ter pequenas diferenças de critério.</li>
          </ol>
        </details>
      )}

      <div className="tool-layout is-wide">
        <div className="tool-stack">
          <section aria-live="polite" className="panel tool-result">
            <span>Preço justo {company ? `de ${company.ticker}` : "por ação"}</span>
            {result ? (
              <>
                <strong>{formatMoney(result.price)}</strong>
                <dl>
                  {gap !== null && <div><dt>Diferença para o preço atual</dt><dd className={gap < 0 ? "expense-text" : "income-text"}>{gap > 0 ? "+" : ""}{percent(gap)}</dd></div>}
                  <div><dt>Valor justo da empresa</dt><dd>{shortMoney(result.total)}</dd></div>
                  <div><dt>Lucros dos {count} anos</dt><dd>{shortMoney(result.projected)}</dd></div>
                  <div><dt>Valor depois de {lastYear + count}</dt><dd>{shortMoney(result.terminal)}<small>{percent(result.terminal / result.total * 100)} do total</small></dd></div>
                </dl>
              </>
            ) : <p>{problem}</p>}
            {result && <SaveTarget key={company?.ticker} options={[{ price: result.price, source: "cashflow" }]} priceTargets={priceTargets} ticker={company?.ticker} />}
          </section>

          <section className="panel">
            <h2>Premissas</h2>
            <div className="tool-fields">
              {field("payout", "Payout médio", { suffix: "%" })}
              {field("roe", "ROE", { suffix: "%", allowNegative: true })}
              {field("growth", "Crescimento esperado", { suffix: "%", allowNegative: true, value: growthText })}
              {field("discount", "Taxa de desconto", { suffix: "%" })}
              {field("terminal", `Crescimento depois de ${lastYear + count}`, { suffix: "%", value: terminalText })}
              {field("price", "Preço atual", { prefix: "R$" })}
              {field("profit", `Lucro base para ${lastYear + 1}`, { prefix: "R$", decimals: 0, allowNegative: true, hint: `Lucro fechado de ${lastYear}. A projeção começa em ${lastYear + 1}.` })}
              {field("shares", "Ações fora da tesouraria", { decimals: 0 })}
              <p className="tool-message">O crescimento vem de ROE × (1 − payout): é o que a empresa cresce com o lucro que não distribui. A taxa de desconto é o retorno que você exige por ano.</p>
            </div>
          </section>
        </div>

        <section className="panel tool-stack">
          <div>
            <div className="tool-table-title">
              <h2>Fluxo de caixa descontado</h2>
              <div aria-label="Anos projetados" className="investment-entry-tabs" role="group">
                {[3, 5].map((option) => (
                  <button aria-pressed={count === option} className={count === option ? "entry-tab active" : "entry-tab"} key={option} onClick={() => { setCount(option); setTypedGrowths({}); }} type="button">{option} anos</button>
                ))}
              </div>
            </div>
            <table className="cashflow-table">
              <thead><tr><th scope="col">Ano</th><th scope="col">Lucro</th><th scope="col">Crescimento</th><th scope="col">Valor hoje</th></tr></thead>
              <tbody>
                {history.map((item) => {
                  const previous = company.years.find((row) => row.year === item.year - 1);
                  const growth = previous?.profit > 0 ? (item.profit / previous.profit - 1) * 100 : null;
                  return (
                    <tr className="is-past" key={item.year}>
                      <th scope="row">{item.year}</th>
                      <td>{shortMoney(item.profit)}</td>
                      <td className={growth === null ? undefined : growth < 0 ? "expense-text" : "income-text"}>{growth === null ? "—" : percent(growth)}</td>
                      <td>—</td>
                    </tr>
                  );
                })}
                {growthTexts.map((text, index) => (
                  <tr className="is-projected" key={lastYear + index + 1}>
                    <th scope="row">{lastYear + index + 1}</th>
                    <td>{result ? shortMoney(result.rows[index].profit) : "—"}</td>
                    <td><NumberInput allowNegative aria-label={`Crescimento em ${lastYear + index + 1}`} onChange={(value) => setTypedGrowths((current) => ({ ...current, [index]: value }))} suffix="%" value={text} /></td>
                    <td>{result ? shortMoney(result.rows[index].present) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="tool-message">
            {company?.trailingProfit != null && <p>Lucro dos últimos 12 meses: {shortMoney(company.trailingProfit)}.</p>}
            {company && company.currency !== "BRL" && <p>A empresa publica em outra moeda. Os lucros foram convertidos pelo câmbio de hoje.</p>}
            {company?.unit > 1 && <p>Cada {company.ticker} junta {company.unit} ações, e a conta já considera isso.</p>}
            <p>Usa o lucro como se fosse o caixa da empresa, e pequenas mudanças nas premissas mexem muito no preço. É uma estimativa, não uma recomendação de compra ou venda.</p>
          </div>
        </section>
      </div>
    </>
  );
}

export default StockCashFlow;
