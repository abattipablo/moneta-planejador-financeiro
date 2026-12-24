import { useEffect, useState } from "react";
import GrowthChart from "../components/GrowthChart";
import NumberInput from "../components/NumberInput";
import { sumYearlyDividends } from "../lib/calculators";
import { getToday, monthlySeries, roundMoney, shiftMonth } from "../lib/finance";
import { allTools, getHint, getInitial, runTool, toolGroups } from "../lib/tools";
import { callMarketData } from "../lib/useMarketData";

/** Média de gastos dos três últimos meses fechados que tiveram algum gasto. */
function getMonthlyExpense(transactions) {
  const lastMonth = shiftMonth(getToday().slice(0, 7), -1);
  const months = monthlySeries(transactions, lastMonth, 3).filter((item) => item.expense > 0);
  return months.length > 0 ? roundMoney(months.reduce((total, item) => total + item.expense, 0) / months.length) : null;
}

/** Busca preço e proventos de um código para não precisar digitar. */
function AssetLookup({ investments, onFound, type }) {
  const [ticker, setTicker] = useState("");
  const [message, setMessage] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const owned = investments.filter((item) => item.type === type);

  async function handleSearch(event) {
    event.preventDefault();
    const code = ticker.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}\d{1,2}$/.test(code)) {
      setMessage({ isError: true, text: "Digite o código completo, como PETR4 ou HGLG11." });
      return;
    }
    setMessage(null);
    setIsLoading(true);
    const today = getToday();
    try {
      const data = await callMarketData({
        action: "assets", assets: [{ ticker: code, type }], startDate: `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`,
      });
      const asset = data.assets.find((item) => item.ticker === code && item.price > 0);
      if (!asset) throw new Error("Não encontrei esse código. Confira se ele está certo.");
      const dividends = sumYearlyDividends(asset.dividends, today);
      onFound({ price: String(roundMoney(asset.price)), dividends: dividends > 0 ? String(dividends) : "" });
      setMessage({ text: dividends > 0 ? `Preço e proventos de ${code} preenchidos.` : `Preço de ${code} preenchido. Não encontrei proventos nos últimos 12 meses.` });
    } catch (error) {
      setMessage({ isError: true, text: error.message });
    }
    setIsLoading(false);
  }

  return (
    <form className="form-field tool-lookup" onSubmit={handleSearch}>
      <label htmlFor="tool-ticker">Buscar pelo código</label>
      <div>
        <input autoComplete="off" id="tool-ticker" list="tool-tickers" maxLength="6" onChange={(event) => setTicker(event.target.value)} placeholder={type === "Ações" ? "Ex.: PETR4" : "Ex.: HGLG11"} type="text" value={ticker} />
        <button className="secondary-button" disabled={isLoading} type="submit">{isLoading ? "Buscando..." : "Buscar"}</button>
      </div>
      <datalist id="tool-tickers">{owned.map((item) => <option key={item.id} value={item.ticker}>{item.name}</option>)}</datalist>
      {message && <small className={message.isError ? "expense-text" : undefined} role={message.isError ? "alert" : "status"}>{message.text}</small>}
    </form>
  );
}

function ToolResult({ result }) {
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
      {result.years && <GrowthChart years={result.years} />}
      {result.note && <p>{result.note}</p>}
    </section>
  );
}

function Tools({ investments, onGetMarketIndicators, transactions }) {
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
      </section>
    );
  }

  const context = { cdi, monthlyExpense: getMonthlyExpense(transactions) };
  const typed = answers[tool.key] ?? {};
  const values = Object.fromEntries(tool.fields.map((field) => [field.key, typed[field.key] ?? getInitial(field, context)]));
  const change = (changes) => setAnswers((current) => ({ ...current, [tool.key]: { ...current[tool.key], ...changes } }));

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>{tool.title}</h1>
          <p>{tool.summary}</p>
        </div>
        <button className="secondary-button" onClick={() => openTool(null)} type="button">Todas as ferramentas</button>
      </header>
      <div className="tool-layout">
        <section aria-label="Dados da conta" className="panel tool-fields">
          {tool.assetType && <AssetLookup investments={investments} key={tool.key} onFound={change} type={tool.assetType} />}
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
        <ToolResult result={runTool(tool, values)} />
      </div>
    </section>
  );
}

export default Tools;
