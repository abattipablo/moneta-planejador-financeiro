import { useState } from "react";
import GrowthChart from "../components/GrowthChart";
import NumberInput from "../components/NumberInput";
import { formatMoney, getToday } from "../lib/finance";
import { planRetirement } from "../lib/retirement";

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const defaults = { retireAge: "65", untilAge: "90", income: "5000", otherIncome: "0", monthly: "500", annual: "9", inflation: "4.5", mode: "keep" };
const currentYear = Number(getToday().slice(0, 4));

/** A idade muda todo ano, por isso o perfil guarda o ano de nascimento. */
function readForm(saved, portfolioValue) {
  const { birthYear, initial, ...values } = saved ?? {};
  return {
    ...defaults, ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)])),
    age: birthYear ? String(currentYear - birthYear) : "", usesPortfolio: saved ? initial === null : portfolioValue > 0,
    initial: String(initial ?? 0),
  };
}

function getProblem({ age, retireAge, untilAge, mode }) {
  if (!age) return "Preencha sua idade para ver o plano.";
  if (age < 10 || age > 90) return "Informe uma idade entre 10 e 90 anos.";
  if (retireAge <= age || retireAge > 95) return "A idade para parar precisa ser maior que a sua e no máximo 95 anos.";
  if (mode === "spend" && (untilAge <= retireAge || untilAge > 120)) return "O dinheiro precisa durar até uma idade maior que a da aposentadoria, no máximo 120 anos.";
  return null;
}

function Retirement({ plan, portfolioValue }) {
  const [form, setForm] = useState(() => readForm(plan.value, portfolioValue));
  const [message, setMessage] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const change = (name) => (value) => {
    setMessage(null);
    setForm((current) => ({ ...current, [name]: value }));
  };

  const numbers = Object.fromEntries(["age", "retireAge", "untilAge", "income", "otherIncome", "monthly", "annual", "inflation"]
    .map((name) => [name, Number(form[name] || 0)]));
  const values = { ...numbers, mode: form.mode, initial: form.usesPortfolio ? portfolioValue : Number(form.initial || 0) };
  const problem = getProblem(values);
  const result = problem ? { error: problem } : planRetirement(values);
  const lower = result.error ? null : planRetirement({ ...values, annual: values.annual - 2 });
  const isEnough = !result.error && result.monthlyIncome >= values.income - 0.005;
  const sliderEnd = Math.max(2000, Math.ceil(Math.max(numbers.monthly, (result.needed ?? 0) * 1.5) / 1000) * 1000);

  async function handleSave(event) {
    event.preventDefault();
    if (problem) return;
    setIsSaving(true);
    const { age, ...rest } = numbers;
    const error = await plan.save({ ...rest, mode: form.mode, birthYear: currentYear - age, initial: form.usesPortfolio ? null : values.initial });
    setIsSaving(false);
    setMessage(error ? { error: true, text: error } : { text: "Plano salvo na sua conta." });
  }

  const field = (name, label, props, hint) => (
    <label className="form-field" htmlFor={`retirement-${name}`}>
      {label}
      <NumberInput id={`retirement-${name}`} onChange={change(name)} value={form[name]} {...props} />
      {hint && <small>{hint}</small>}
    </label>
  );

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Aposentadoria</h1>
          <p>Quanto você terá por mês se guardar um valor todo mês. Tudo em dinheiro de hoje.</p>
        </div>
      </header>

      <div className="tool-layout">
        <form className="panel tool-fields" onSubmit={handleSave}>
          {field("age", "Sua idade", { decimals: 0, suffix: "anos" })}
          {field("retireAge", "Quero parar com", { decimals: 0, suffix: "anos" })}
          {field("income", "Renda que quero por mês", { prefix: "R$" }, "Pense no custo de vida de hoje. A inflação já entra na conta.")}
          {field("otherIncome", "INSS e outras rendas por mês", { prefix: "R$" }, "Só o que você já espera receber.")}
          <label className="form-field" htmlFor="retirement-from">
            Já tenho guardado
            <select id="retirement-from" onChange={(event) => change("usesPortfolio")(event.target.value === "portfolio")} value={form.usesPortfolio ? "portfolio" : "typed"}>
              <option value="portfolio">Minha carteira · {formatMoney(portfolioValue)}</option>
              <option value="typed">Digitar outro valor</option>
            </select>
            {form.usesPortfolio && <small>Se parte dela já tem outro destino, digite só o que é da aposentadoria.</small>}
          </label>
          {!form.usesPortfolio && field("initial", "Valor guardado", { prefix: "R$" })}
          {field("monthly", "Guardo por mês", { prefix: "R$" }, "Supõe que você aumenta o valor todo ano pela inflação.")}
          {field("annual", "Rendimento ao ano", { suffix: "%" })}
          {field("inflation", "Inflação ao ano", { suffix: "%" })}
          <label className="form-field" htmlFor="retirement-mode">
            Depois de parar
            <select id="retirement-mode" onChange={(event) => change("mode")(event.target.value)} value={form.mode}>
              <option value="keep">Viver só do rendimento</option>
              <option value="spend">Usar o dinheiro aos poucos</option>
            </select>
          </label>
          {form.mode === "spend" && field("untilAge", "O dinheiro deve durar até", { decimals: 0, suffix: "anos" })}
          <button className="primary-button" disabled={isSaving || Boolean(problem)} type="submit">{isSaving ? "Salvando..." : "Salvar plano"}</button>
          {message && <p className={message.error ? "form-submit-error" : undefined} role={message.error ? "alert" : "status"}>{message.text}</p>}
        </form>

        {result.error ? (
          <section aria-live="polite" className="panel tool-result"><span>Seu plano</span><p>{result.error}</p></section>
        ) : (
          <section aria-label="Resultado" className="panel tool-result retirement-result">
            <span>Renda aos {numbers.retireAge} anos, em dinheiro de hoje</span>
            <strong>{formatMoney(result.monthlyIncome)} por mês</strong>
            <div aria-label={`${Math.floor(result.share * 100)}% da renda desejada`} className="goal-progress" role="img">
              <span className={isEnough ? "completed" : ""} style={{ width: `${Math.min(result.share * 100, 100)}%` }} />
            </div>
            <p className={isEnough ? "income-text" : "expense-text"}>
              {isEnough
                ? `Você chega nos ${formatMoney(values.income)} que quer.`
                : `É ${Math.floor(result.share * 100)}% dos ${formatMoney(values.income)} que você quer. Faltam ${formatMoney(values.income - result.monthlyIncome)} por mês.`}
            </p>

            <div className="goal-plan">
              <label htmlFor="retirement-slider"><span>Guardando por mês</span><strong>{formatMoney(values.monthly)}</strong></label>
              <input
                id="retirement-slider" max={sliderEnd} min="0" onChange={(event) => change("monthly")(event.target.value)}
                step={sliderEnd > 10000 ? 100 : 50} type="range" value={values.monthly}
              />
              {!isEnough && (
                <p>
                  Para chegar lá, guarde <strong>{formatMoney(result.needed)}</strong> por mês.{" "}
                  <button className="text-button" onClick={() => change("monthly")(String(result.needed))} type="button">Usar esse valor</button>
                </p>
              )}
            </div>

            <GrowthChart describe={(item) => `Aos ${numbers.age + item.month / 12} anos`} key={`${numbers.age}-${numbers.retireAge}`} startAge={numbers.age} target={result.target} unit="age" years={result.years} />

            <dl>
              <div><dt>Patrimônio necessário</dt><dd>{formatMoney(result.target)}</dd></div>
              <div><dt>Patrimônio no seu plano</dt><dd>{formatMoney(result.total)}</dd></div>
              <div><dt>Com esse valor, dá para parar</dt><dd>{result.earliest === null ? "Ainda não" : result.earliest <= numbers.age ? "Hoje" : `Aos ${result.earliest} anos`}</dd></div>
              <div><dt>Se render 2 pontos a menos ao ano</dt><dd>{lower.error ? "Não supera a inflação" : `${formatMoney(lower.monthlyIncome)} por mês`}</dd></div>
              <div><dt>Na sua conta, aos {numbers.retireAge} anos</dt><dd>{formatMoney(result.futureIncome)} por mês<small>Valor com a inflação, que compra o mesmo que {formatMoney(result.monthlyIncome)} hoje</small></dd></div>
            </dl>
            <p>Rendimento de {number.format(result.realAnnual)}% ao ano acima da inflação. É uma estimativa: não desconta imposto, e em prazos longos uma diferença pequena no rendimento muda muito o resultado.</p>
          </section>
        )}
      </div>
    </section>
  );
}

export default Retirement;
