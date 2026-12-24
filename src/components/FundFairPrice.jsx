import { useEffect, useState } from "react";
import { formatDate, formatMoney, getToday } from "../lib/finance";
import { describeSource, loadAsset } from "../lib/assetSnapshots";
import { callMarketData } from "../lib/useMarketData";
import { compoundSince, getGordonPrice, getNetRate, listReferences, shiftYear, summarizeIncome } from "../lib/valuation";
import AssetLookup from "./AssetLookup";
import NumberInput from "./NumberInput";
import SaveTarget from "./SaveTarget";

const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (value) => `${decimal.format(value)}%`;
const income = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
const manualReferences = [
  { key: "real", name: "Outra taxa acima da inflação", isReal: true, isManual: true, years: 5 },
  { key: "nominal", name: "Outra taxa, já com a inflação", isReal: false, isManual: true, years: 5 },
];
const label = (rate, isReal) => (isReal ? `IPCA + ${percent(rate)}` : `${percent(rate)} ao ano`);

async function loadReferences(today) {
  const [treasury, rates] = await Promise.allSettled([
    callMarketData({ action: "treasury", bonds: [] }), callMarketData({ action: "rates", startDate: shiftYear(today, -1) }),
  ]);
  const series = rates.value ?? {};
  const cdi = compoundSince(series.cdi, shiftYear(today, -1));
  // O IPCA é datado no dia 1 de cada mês e sai com atraso: valem os doze últimos publicados.
  const inflation = compoundSince(series.ipca?.slice(-12), "");
  return {
    date: treasury.value?.date ?? null, inflation,
    list: [...listReferences(treasury.value?.titles, today), ...(cdi ? [{ key: "cdi", name: "CDI de 12 meses", isReal: false, rate: cdi, years: 5 }] : [])],
  };
}

function PriceGauge({ fair, price }) {
  const gap = (price / fair - 1) * 100;
  const position = Math.min(Math.max(50 - gap / 30 * 50, 0), 100);
  return (
    <div className="price-gauge">
      <div aria-hidden="true"><span>30% acima</span><span>Preço justo</span><span>30% abaixo</span></div>
      <div aria-hidden="true" className="price-gauge-track"><i style={{ left: `${position}%` }} /></div>
      <p>Preço atual <strong className={gap > 0 ? "expense-text" : "income-text"}>{percent(Math.abs(gap))} {gap > 0 ? "acima" : "abaixo"}</strong> do preço justo</p>
    </div>
  );
}

function FundFairPrice({ investments, priceTargets }) {
  const [fund, setFund] = useState(null);
  const [references, setReferences] = useState(null);
  const [typed, setTyped] = useState({});

  useEffect(() => {
    let isActive = true;
    loadReferences(getToday()).then((data) => {
      if (isActive) setReferences(data);
    });
    return () => {
      isActive = false;
    };
  }, []);

  async function handleSearch(ticker, force) {
    const found = await loadAsset(ticker, "Fundos imobiliários", { force });
    const { asset } = found;
    const summary = summarizeIncome(asset.dividends, getToday());
    setFund({ ticker, summary });
    // Valores do fundo anterior não servem para este; as taxas escolhidas continuam.
    setTyped((current) => ({ ...current, price: String(Number(asset.price.toFixed(2))), base: summary ? "median" : "other", income: "", bookValue: "" }));
    return summary ? describeSource(found) : `Preço de ${ticker} preenchido. Não encontrei rendimentos nos últimos 12 meses, então informe o valor por mês.`;
  }

  const change = (key) => (value) => setTyped((current) => ({ ...current, [key]: value }));
  const options = [...(references?.list ?? []), ...manualReferences];
  const suggested = options.find((item) => item.isReal && !item.isManual && item.years >= 5) ?? options[0];
  const reference = options.find((item) => item.key === typed.reference) ?? suggested;
  const inflation = Number(typed.inflation ?? references?.inflation?.toFixed(2) ?? 0);
  const rate = reference.isManual ? Number(typed.rate ?? 0) : reference.rate;
  const isNet = (typed.tax ?? "net") === "net";
  const net = rate > 0 ? getNetRate({ rate, isReal: reference.isReal, inflation, years: reference.years }) : null;
  const usedRate = net ? (isNet ? net.net : rate) : null;
  const premium = typed.premium ?? "2";
  const growth = typed.growth ?? "0";
  const required = usedRate === null ? null : usedRate + Number(premium);

  const summary = fund?.summary;
  const base = summary ? typed.base ?? "median" : "other";
  const yearly = base === "median" ? summary.median * 12 : base === "last" ? summary.last * 12 : base === "total" ? summary.total : Number(typed.income ?? 0) * 12;
  const price = Number(typed.price ?? 0);
  const bookValue = Number(typed.bookValue ?? 0);
  const fair = yearly > 0 && required !== null ? getGordonPrice(yearly, required, Number(growth)) : null;
  const problem = !(yearly > 0) ? "Busque um fundo ou informe o rendimento por mês."
    : required === null ? (references ? "Informe a taxa de referência." : "Buscando as taxas do Tesouro...")
      : fair === null ? "A taxa exigida precisa ser maior que o crescimento." : null;
  const spread = required === null ? 0 : required - Number(growth);

  return (
    <>
      <section className="panel tool-search">
        <AssetLookup investments={investments} onSearch={handleSearch} type="Fundos imobiliários" />
      </section>

      <div className="tool-layout">
        <section aria-live="polite" className="panel tool-result">
          <span>Preço justo{fund && ` de ${fund.ticker}`}</span>
          {problem ? <p>{problem}</p> : (
            <>
              <strong>{formatMoney(fair)}</strong>
              {price > 0 && <PriceGauge fair={fair} price={price} />}
              <dl>
                {price > 0 && <div><dt>Preço atual</dt><dd>{formatMoney(price)}</dd></div>}
                <div><dt>Rendimento usado</dt><dd>{income.format(yearly / 12)} por mês</dd></div>
                <div><dt>Taxa exigida</dt><dd>{label(required, reference.isReal)}</dd></div>
                {price > 0 && summary && <div><dt>Rendimento em 12 meses</dt><dd>{percent(summary.total / price * 100)}</dd></div>}
                {price > 0 && bookValue > 0 && <div><dt>P/VP</dt><dd>{decimal.format(price / bookValue)}</dd></div>}
                {spread > 1 && <div><dt>Se a taxa mudar 1 ponto</dt><dd>{formatMoney(getGordonPrice(yearly, required + 1, Number(growth)))} a {formatMoney(getGordonPrice(yearly, required - 1, Number(growth)))}</dd></div>}
              </dl>
              <SaveTarget key={fund?.ticker} options={[{ price: fair, source: "gordon" }]} priceTargets={priceTargets} ticker={fund?.ticker} />
              <details className="tool-steps">
                <summary>Como a conta é feita</summary>
                <ol>
                  <li>Rendimento em um ano: {formatMoney(yearly)}.</li>
                  <li>{reference.name}: {label(rate, reference.isReal)}{isNet && `, que vira ${label(net.net, reference.isReal)} depois de ${percent(net.tax)} de imposto`}.</li>
                  <li>Com o prêmio de risco de {percent(Number(premium))}, a taxa exigida é {label(required, reference.isReal)}.</li>
                  <li>Preço justo: {formatMoney(yearly * (1 + Number(growth) / 100))} ÷ ({percent(required)} − {percent(Number(growth))}) = {formatMoney(fair)}.</li>
                </ol>
              </details>
            </>
          )}
          <p>Supõe que o fundo pague o mesmo para sempre, corrigido pelo crescimento informado. Não prevê vacância, calote nem novas emissões. É uma estimativa, não uma recomendação de compra ou venda.</p>
        </section>

        <section aria-label="Premissas" className="panel tool-fields">
          <label className="form-field" htmlFor="gordon-price">Preço atual
            <NumberInput id="gordon-price" onChange={change("price")} prefix="R$" value={typed.price ?? ""} />
          </label>
          <label className="form-field" htmlFor="gordon-book">VP por cota (opcional)
            <NumberInput id="gordon-book" onChange={change("bookValue")} prefix="R$" value={typed.bookValue ?? ""} />
          </label>
          {summary && (
            <label className="form-field is-full" htmlFor="gordon-base">Rendimento usado
              <select id="gordon-base" onChange={(event) => change("base")(event.target.value)} value={base}>
                <option value="median">Mediana dos meses · {income.format(summary.median)}</option>
                <option value="last">Último · {income.format(summary.last)}</option>
                <option value="total">Total de 12 meses · {income.format(summary.total)}</option>
                <option value="other">Outro valor</option>
              </select>
            </label>
          )}
          {base === "other" && (
            <label className="form-field" htmlFor="gordon-income">Rendimento por mês
              <NumberInput decimals={4} id="gordon-income" onChange={change("income")} prefix="R$" value={typed.income ?? ""} />
            </label>
          )}
          <label className="form-field is-full" htmlFor="gordon-reference">Comparar com
            <select id="gordon-reference" onChange={(event) => change("reference")(event.target.value)} value={reference.key}>
              {options.map((item) => <option key={item.key} value={item.key}>{item.name}{!item.isManual && ` · ${label(item.rate, item.isReal)}`}</option>)}
            </select>
          </label>
          {reference.isManual && (
            <label className="form-field" htmlFor="gordon-rate">Taxa ao ano
              <NumberInput id="gordon-rate" onChange={change("rate")} suffix="%" value={typed.rate ?? ""} />
            </label>
          )}
          <label className="form-field is-full" htmlFor="gordon-tax">Imposto do título
            <select id="gordon-tax" onChange={(event) => change("tax")(event.target.value)} value={isNet ? "net" : "gross"}>
              <option value="net">Descontar{net && ` · ${label(net.net, reference.isReal)}`}</option>
              <option value="gross">Não descontar{rate > 0 && ` · ${label(rate, reference.isReal)}`}</option>
            </select>
          </label>
          {isNet && reference.isReal && (
            <label className="form-field" htmlFor="gordon-inflation">Inflação ao ano
              <NumberInput id="gordon-inflation" onChange={change("inflation")} suffix="%" value={typed.inflation ?? references?.inflation?.toFixed(2) ?? ""} />
            </label>
          )}
          <label className="form-field" htmlFor="gordon-premium">Prêmio de risco
            <NumberInput id="gordon-premium" onChange={change("premium")} suffix="%" value={premium} />
            <input aria-label="Ajustar prêmio de risco" className="tool-range" max="8" min="0" onChange={(event) => change("premium")(event.target.value)} step="0.25" type="range" value={Number(premium)} />
          </label>
          <label className="form-field" htmlFor="gordon-growth">{reference.isReal ? "Crescimento além da inflação" : "Crescimento ao ano"}
            <NumberInput allowNegative id="gordon-growth" onChange={change("growth")} suffix="%" value={growth} />
            <input aria-label="Ajustar crescimento" className="tool-range" max="6" min="-4" onChange={(event) => change("growth")(event.target.value)} step="0.25" type="range" value={Number(growth) || 0} />
          </label>
          <p className="tool-message">
            O rendimento do FII é isento de imposto, por isso a taxa do título é comparada já descontada. Para fundos de tijolo, use o Tesouro IPCA+; para fundos de papel, o Prefixado ou o CDI.
            {references?.date && ` Taxas do Tesouro de ${formatDate(references.date)}.`}
          </p>
        </section>
      </div>
    </>
  );
}

export default FundFairPrice;
