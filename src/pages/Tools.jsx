import { useEffect, useState } from "react";
import AssetLookup from "../components/AssetLookup";
import FundFairPrice from "../components/FundFairPrice";
import GrowthChart from "../components/GrowthChart";
import NumberInput from "../components/NumberInput";
import SaveTarget from "../components/SaveTarget";
import StockCashFlow from "../components/StockCashFlow";
import { sumYearlyDividends } from "../lib/calculators";
import { formatDate, formatMoney, getToday, monthlySeries, roundMoney, shiftMonth } from "../lib/finance";
import { allTools, getHint, getInitial, runTool, toolGroups } from "../lib/tools";
import { targetSources } from "../lib/priceTargets";
import { fetchAsset } from "../lib/useMarketData";
import { shiftYear } from "../lib/valuation";

/** Média de gastos dos três últimos meses fechados que tiveram algum gasto. */
function getMonthlyExpense(transactions) {
  const lastMonth = shiftMonth(getToday().slice(0, 7), -1);
  const months = monthlySeries(transactions, lastMonth, 3).filter((item) => item.expense > 0);
  return months.length > 0 ? roundMoney(months.reduce((total, item) => total + item.expense, 0) / months.length) : null;
}

/** Preço e proventos de um código, para não precisar digitar. */
async function findAsset(ticker, type, onFound) {
  const today = getToday();
  const asset = await fetchAsset(ticker, type, shiftYear(today, -1));
  const dividends = sumYearlyDividends(asset.dividends, today);
  onFound({ ticker, price: String(roundMoney(asset.price)), dividends: dividends > 0 ? String(dividends) : "" });
  return dividends > 0 ? `Preço e proventos de ${ticker} preenchidos.` : `Preço de ${ticker} preenchido. Não encontrei proventos nos últimos 12 meses.`;
}

const customTools = { cashflow: StockCashFlow, gordon: FundFairPrice };

function ToolHeader({ onBack, tool }) {
  return (
    <header className="page-header">
      <div>
        <h1>{tool.title}</h1>
        <p>{tool.summary}</p>
      </div>
      <button className="secondary-button" onClick={onBack} type="button">Todas as ferramentas</button>
    </header>
  );
}

/** Tudo o que já foi salvo, inclusive de ativos que não estão na carteira. */
function SavedTargets({ priceTargets }) {
  const [message, setMessage] = useState("");
  const saved = Object.entries(priceTargets.items).sort(([first], [second]) => first.localeCompare(second));
  if (saved.length === 0 && !message) return null;
  return (
    <section className="tool-group">
      <h2>Preços salvos</h2>
      <ul className="panel saved-targets">
        {saved.map(([ticker, item]) => (
          <li key={ticker}>
            <div><strong>{ticker}</strong><small>{targetSources[item.source]}{item.date && ` · ${formatDate(item.date)}`}</small></div>
            <strong>{formatMoney(item.price)}</strong>
            <button aria-label={`Remover preço de ${ticker}`} className="text-button" onClick={async () => setMessage((await priceTargets.save(ticker, null)) ?? `Preço de ${ticker} removido.`)} type="button">Remover</button>
          </li>
        ))}
        {message && <li role="status">{message}</li>}
      </ul>
    </section>
  );
}

function ToolResult({ priceTargets, result, ticker }) {
  if (result.error || result.missing) {
    return (
      <section aria-live="polite" className="panel tool-result">
        <span>Resultado</span>
        <p>{result.error ?? (result.missing.length > 0 ? `Falta preencher: ${result.missing.join(", ")}.` : "Preencha os campos para ver o resultado.")}</p>
      </section>
    );
  }

  return (
    <section aria-label="Resultado" className="panel tool-result">
      <span>{result.label}</span>
      <strong>{result.value}</strong>
      <dl>
        {result.rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd className={row.tone}>{row.value}{row.hint && <small>{row.hint}</small>}</dd>
          </div>
        ))}
      </dl>
      {result.targets && <SaveTarget key={ticker} options={result.targets} priceTargets={priceTargets} ticker={ticker} />}
      {result.years && <GrowthChart years={result.years} />}
      {result.note && <p>{result.note}</p>}
    </section>
  );
}

function Tools({ investments, onGetMarketIndicators, priceTargets, transactions }) {
  const [openKey, setOpenKey] = useState(null);
  const [answers, setAnswers] = useState({});
  const [cdi, setCdi] = useState(null);
  const tool = allTools.find((item) => item.key === openKey);

  useEffect(() => {
    let isActive = true;
    // Sem resposta, o campo do CDI só fica em branco para a pessoa preencher.
    onGetMarketIndicators().then(({ indicators }) => {
      const value = indicators.find((item) => item.key === "cdi")?.value;
      if (isActive && value > 0) setCdi(value);
    }).catch(() => {});
    return () => {
      isActive = false;
    };
    // O CDI do dia só precisa ser lido uma vez, ao abrir a página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openTool(key) {
    setOpenKey(key);
    window.scrollTo(0, 0);
  }

  if (!tool) {
    return (
      <section>
        <header className="page-header">
          <div>
            <h1>Ferramentas</h1>
            <p>Calculadoras para investir, planejar e decidir.</p>
          </div>
        </header>
        {toolGroups.map((group) => (
          <section className="tool-group" key={group.title}>
            <h2>{group.title}</h2>
            <div className="tool-cards">
              {group.tools.map((item) => (
                <button className="tool-card" key={item.key} onClick={() => openTool(item.key)} type="button">
                  <strong>{item.title}</strong>
                  <span>{item.summary}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        <SavedTargets priceTargets={priceTargets} />
      </section>
    );
  }

  const CustomTool = customTools[tool.key];
  if (CustomTool) {
    return (
      <section>
        <ToolHeader onBack={() => openTool(null)} tool={tool} />
        <CustomTool investments={investments} priceTargets={priceTargets} />
      </section>
    );
  }

  const context = { cdi, monthlyExpense: getMonthlyExpense(transactions) };
  const typed = answers[tool.key] ?? {};
  const values = Object.fromEntries(tool.fields.map((field) => [field.key, typed[field.key] ?? getInitial(field, context)]));
  const change = (changes) => setAnswers((current) => ({ ...current, [tool.key]: { ...current[tool.key], ...changes } }));

  // O lucro e o patrimônio digitados para outro ativo não servem para o novo.
  const fillAsset = (found) => change(found.ticker === typed.ticker ? found : { earnings: "", bookValue: "", ...found });

  return (
    <section>
      <ToolHeader onBack={() => openTool(null)} tool={tool} />
      <div className="tool-layout">
        <section aria-label="Dados da conta" className="panel tool-fields">
          {tool.assetType && <AssetLookup investments={investments} key={tool.key} onSearch={(ticker) => findAsset(ticker, tool.assetType, fillAsset)} type={tool.assetType} />}
          {tool.fields.map((field) => {
            const id = `tool-${tool.key}-${field.key}`;
            const hint = getHint(field, context);
            return (
              <label className="form-field" htmlFor={id} key={field.key}>
                {field.label}{field.optional && !tool.help && " (opcional)"}
                {field.options ? (
                  <select id={id} onChange={(event) => change({ [field.key]: event.target.value })} value={values[field.key]}>
                    {field.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                ) : (
                  <NumberInput allowNegative={field.allowNegative} decimals={field.decimals} id={id} onChange={(value) => change({ [field.key]: value })} prefix={field.prefix} suffix={field.suffix} value={values[field.key]} />
                )}
                {hint && <small>{hint}</small>}
              </label>
            );
          })}
          {tool.help && <p className="tool-message">{tool.help}</p>}
        </section>
        <ToolResult priceTargets={priceTargets} result={runTool(tool, values)} ticker={typed.ticker} />
      </div>
    </section>
  );
}

export default Tools;
