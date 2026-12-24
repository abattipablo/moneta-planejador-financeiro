import {
  compareFixedIncome, compareLoans, getGrahamPrice, getHiddenRate, getMonthlyDeposit, getMonthsToTarget,
  getPresentValue, getYieldPrice, growSavings, toAnnualRate, toMonthlyRate,
} from "./calculators.js";
import { formatMoney } from "./finance.js";

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const percent = (value) => `${number.format(value)}%`;

export function formatMonths(months) {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [
    years > 0 && `${years} ${years === 1 ? "ano" : "anos"}`,
    (rest > 0 || years === 0) && `${rest} ${rest === 1 ? "mês" : "meses"}`,
  ].filter(Boolean).join(" e ");
}

// A margem compara o preço calculado com o de mercado, sem dizer se é hora de comprar.
function compareToPrice(fair, price) {
  if (!price) return [];
  const gap = (price / fair - 1) * 100;
  return [{
    label: "Preço atual", value: formatMoney(price),
    hint: Math.abs(gap) < 0.005 ? "Igual ao calculado" : `${percent(Math.abs(gap))} ${gap > 0 ? "acima" : "abaixo"} do calculado`,
    tone: gap > 0 ? "expense-text" : "income-text",
  }];
}

const money = (key, label, extra) => ({ key, label, prefix: "R$", ...extra });
const rate = (key, label, extra) => ({ key, label, suffix: "%", ...extra });
const count = (key, label, suffix, extra) => ({ key, label, suffix, decimals: 0, ...extra });
const monthsLimit = 600;
const estimateNote = "É uma conta feita com os números informados, não uma recomendação de compra ou venda.";

export const toolGroups = [
  {
    title: "Ações e fundos imobiliários",
    tools: [
      { key: "cashflow", title: "Fluxo de caixa de ação", summary: "Projeta os lucros da empresa e traz para o valor de hoje." },
      { key: "gordon", title: "Preço justo de FII", summary: "Compara o rendimento do fundo com o Tesouro ou o CDI, mais um prêmio de risco." },
      {
        key: "fii", title: "Preço teto de FII", summary: "Quanto pagar por cota para receber o rendimento que você quer.",
        assetType: "Fundos imobiliários",
        fields: [
          money("price", "Preço atual da cota", { optional: true }),
          money("dividends", "Rendimento por cota em 12 meses", { decimals: 4, min: 0.0001 }),
          rate("wanted", "Rendimento desejado ao ano", { initial: "10", min: 0.01 }),
          money("bookValue", "Valor patrimonial por cota", { optional: true }),
        ],
        compute({ price, dividends, wanted, bookValue }) {
          const fair = getYieldPrice(dividends, wanted);
          return {
            label: "Preço teto pelo rendimento", value: formatMoney(fair), targets: [{ price: fair, source: "yield" }],
            rows: [
              ...compareToPrice(fair, price),
              ...(price ? [{ label: "Rendimento no preço atual", value: `${percent(dividends / price * 100)} ao ano` }] : []),
              ...(price && bookValue ? [{ label: "P/VP", value: number.format(price / bookValue), hint: price < bookValue ? "Abaixo do valor patrimonial" : price > bookValue ? "Acima do valor patrimonial" : "Igual ao valor patrimonial" }] : []),
              ...(price && dividends ? [{ label: "Cotas para comprar outra por mês", value: number.format(Math.ceil(price / (dividends / 12))), hint: "Quando o rendimento mensal paga uma cota nova" }] : []),
            ],
            note: `Supõe que o fundo continue pagando o mesmo que nos últimos 12 meses. ${estimateNote}`,
          };
        },
      },
      {
        key: "stock", title: "Preço justo de ação", summary: "Compara os métodos de Graham e de Bazin com o preço atual.",
        assetType: "Ações",
        fields: [
          money("price", "Preço atual da ação", { optional: true }),
          money("earnings", "Lucro por ação (LPA)", { allowNegative: true, optional: true }),
          money("bookValue", "Valor patrimonial por ação (VPA)", { allowNegative: true, optional: true }),
          money("dividends", "Proventos por ação em 12 meses", { decimals: 4, optional: true }),
          rate("wanted", "Rendimento desejado ao ano", { initial: "6", min: 0.01 }),
        ],
        help: "O LPA e o VPA aparecem na página da ação em sites como o Investidor10. Preencha os dois, os proventos ou tudo.",
        compute({ price, earnings, bookValue, dividends, wanted }) {
          const hasGraham = earnings !== null && bookValue !== null;
          const graham = hasGraham ? getGrahamPrice(earnings, bookValue) : null;
          const bazin = dividends > 0 ? getYieldPrice(dividends, wanted) : null;
          if (graham === null && bazin === null) {
            return hasGraham ? { error: "A fórmula de Graham só funciona com lucro e patrimônio positivos." } : null;
          }
          const [main, other] = graham !== null ? [["Graham", graham], ["Bazin", bazin]] : [["Bazin", bazin], ["Graham", null]];
          return {
            label: `Preço justo por ${main[0]}`, value: formatMoney(main[1]),
            targets: [{ price: graham, source: "graham" }, { price: bazin, source: "bazin" }].filter((item) => item.price !== null),
            rows: [
              ...compareToPrice(main[1], price),
              ...(other[1] !== null ? [{ label: `Preço teto por ${other[0]}`, value: formatMoney(other[1]) }] : []),
              ...(price && earnings > 0 ? [{ label: "P/L", value: number.format(price / earnings) }] : []),
              ...(price && bookValue > 0 ? [{ label: "P/VP", value: number.format(price / bookValue) }] : []),
              ...(price && dividends > 0 ? [{ label: "Rendimento no preço atual", value: `${percent(dividends / price * 100)} ao ano` }] : []),
            ],
            note: `Graham parte do lucro e do patrimônio; Bazin, dos proventos. Um ano fora do comum distorce os dois. ${estimateNote}`,
          };
        },
      },
    ],
  },
  {
    title: "Investimentos",
    tools: [
      {
        key: "compound", title: "Juros compostos", summary: "Quanto o seu dinheiro vira com depósitos todo mês.",
        fields: [
          money("initial", "Valor inicial", { initial: "1000" }),
          money("monthly", "Depósito por mês", { initial: "500" }),
          rate("annual", "Rendimento ao ano", { initial: "10" }),
          count("years", "Por quanto tempo", "anos", { initial: "10", min: 1, max: 50 }),
        ],
        compute({ initial, monthly, annual, years }) {
          const result = growSavings({ initial, monthly, rate: toMonthlyRate(annual), months: years * 12 });
          return {
            label: `Total em ${formatMonths(years * 12)}`, value: formatMoney(result.total),
            rows: [
              { label: "Saiu do seu bolso", value: formatMoney(result.applied) },
              { label: "Ganho com juros", value: formatMoney(result.interest), tone: "income-text" },
            ],
            years: result.years,
            note: "Não desconta imposto nem inflação.",
          };
        },
      },
      {
        key: "goal", title: "Quanto guardar por mês", summary: "O depósito mensal para chegar a um valor no prazo.",
        fields: [
          money("target", "Quero chegar em", { min: 0.01 }),
          money("initial", "Já tenho", { initial: "0" }),
          rate("annual", "Rendimento ao ano", { initial: "10" }),
          count("months", "Prazo", "meses", { initial: "24", min: 1, max: monthsLimit }),
        ],
        compute({ target, initial, annual, months }) {
          const monthlyRate = toMonthlyRate(annual);
          const deposit = getMonthlyDeposit({ target, initial, rate: monthlyRate, months });
          const applied = initial + deposit * months;
          return {
            label: "Guarde por mês", value: formatMoney(deposit),
            rows: [
              { label: "Prazo", value: formatMonths(months) },
              { label: "Sai do seu bolso", value: formatMoney(applied) },
              { label: "Vem dos juros", value: formatMoney(Math.max(target - applied, 0)), tone: "income-text" },
              { label: "Sem render nada", value: `${formatMoney(Math.max(target - initial, 0) / months)} por mês` },
            ],
            note: deposit === 0 ? "O que você já tem chega ao valor só com o rendimento." : "Não desconta imposto nem inflação.",
          };
        },
      },
      {
        key: "income", title: "Viver de renda", summary: "O patrimônio para receber uma renda por mês e o tempo até lá.",
        fields: [
          money("wanted", "Renda desejada por mês", { initial: "5000", min: 0.01 }),
          rate("annual", "Rendimento acima da inflação ao ano", { initial: "5", min: 0.01 }),
          money("initial", "Já tenho investido", { initial: "0" }),
          money("monthly", "Invisto por mês", { initial: "1000" }),
        ],
        compute({ wanted, annual, initial, monthly }) {
          const monthlyRate = toMonthlyRate(annual);
          const target = wanted / monthlyRate;
          const months = getMonthsToTarget({ target, initial, monthly, rate: monthlyRate });
          return {
            label: "Patrimônio necessário", value: formatMoney(target),
            rows: [
              { label: "Tempo até lá", value: months === null ? "Mais de 100 anos" : months === 0 ? "Você já chegou" : formatMonths(months) },
              { label: "Renda com o que já tem", value: `${formatMoney(initial * monthlyRate)} por mês` },
            ],
            note: "Como o rendimento já é acima da inflação, os valores estão em dinheiro de hoje e o patrimônio não diminui com a renda.",
          };
        },
      },
      {
        key: "fixed", title: "CDB ou LCI", summary: "Qual rende mais depois do imposto de renda.",
        fields: [
          money("amount", "Valor aplicado", { initial: "10000", min: 0.01 }),
          count("months", "Prazo", "meses", { initial: "12", min: 1, max: monthsLimit }),
          rate("cdi", "CDI ao ano", { initial: ({ cdi }) => cdi ?? "", min: 0.01 }),
          rate("taxed", "CDB paga do CDI", { initial: "110" }),
          rate("exempt", "LCI ou LCA paga do CDI", { initial: "92" }),
        ],
        compute({ amount, months, cdi, taxed, exempt }) {
          const result = compareFixedIncome({ amount, months, cdi, taxedPercent: taxed, exemptPercent: exempt });
          const gap = result.taxedNet - result.exempt;
          return {
            label: Math.abs(gap) < 0.01 ? "Os dois rendem igual" : `${gap > 0 ? "CDB" : "LCI ou LCA"} rende mais`,
            value: formatMoney(Math.abs(gap)),
            rows: [
              { label: "Ganho do CDB, sem o imposto", value: formatMoney(result.taxedNet), hint: `${formatMoney(result.taxedGross)} menos ${percent(result.tax * 100)} de IR` },
              { label: "Ganho da LCI ou LCA", value: formatMoney(result.exempt), hint: "Isenta de imposto" },
              { label: "Para empatar, a LCI precisa pagar", value: `${percent(result.equivalent)} do CDI` },
            ],
            note: "Considera o CDI parado durante todo o prazo. O IOF, cobrado em resgates antes de 30 dias, não entra.",
          };
        },
      },
      {
        key: "rate", title: "Taxa mensal e anual", summary: "Converte uma taxa de um período para o outro.",
        fields: [
          rate("value", "Taxa", { initial: "1", decimals: 4 }),
          { key: "period", label: "Essa taxa é", options: [["month", "ao mês"], ["year", "ao ano"]], initial: "month" },
        ],
        compute({ value, period }) {
          const isMonthly = period === "month";
          const converted = isMonthly ? toAnnualRate(value) : toMonthlyRate(value) * 100;
          return {
            label: isMonthly ? "Taxa ao ano" : "Taxa ao mês",
            value: `${converted.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%`,
            rows: [{ label: "R$ 1.000,00 em 12 meses", value: formatMoney(1000 * (1 + (isMonthly ? toAnnualRate(value) : value) / 100)) }],
            note: "Conta com juros compostos, por isso 1% ao mês passa de 12% ao ano.",
          };
        },
      },
    ],
  },
  {
    title: "Dia a dia",
    tools: [
      {
        key: "reserve", title: "Reserva de emergência", summary: "Quanto guardar para imprevistos, com base no seu gasto.",
        fields: [
          money("expense", "Gasto por mês", { initial: ({ monthlyExpense }) => monthlyExpense ?? "", min: 0.01, hint: ({ monthlyExpense }) => monthlyExpense && "Preenchido com a sua média recente no Moneta." }),
          count("months", "Meses de proteção", "meses", { initial: "6", min: 1, max: 60 }),
          money("initial", "Já tenho guardado", { initial: "0" }),
          money("monthly", "Consigo guardar por mês", { initial: "500" }),
        ],
        compute({ expense, months, initial, monthly }) {
          const target = expense * months;
          const missing = Math.max(target - initial, 0);
          return {
            label: "Sua reserva ideal", value: formatMoney(target),
            rows: [
              { label: "Falta guardar", value: formatMoney(missing) },
              { label: "Tempo até completar", value: missing === 0 ? "Já está completa" : monthly > 0 ? formatMonths(Math.ceil(missing / monthly - 1e-9)) : "Informe quanto guarda por mês" },
              { label: "Hoje cobre", value: `${number.format(initial / expense)} meses de gasto` },
            ],
            note: "Quem tem salário fixo costuma usar de 3 a 6 meses; quem é autônomo, de 6 a 12.",
          };
        },
      },
      {
        key: "cash", title: "À vista ou parcelado", summary: "Se o desconto compensa ou se vale deixar o dinheiro render.",
        fields: [
          money("cash", "Preço à vista", { min: 0.01 }),
          money("installment", "Valor de cada parcela", { min: 0.01 }),
          count("count", "Número de parcelas", "vezes", { initial: "10", min: 1, max: 120 }),
          rate("monthlyRate", "Seu dinheiro rende ao mês", { initial: "0.9" }),
          { key: "start", label: "Primeira parcela", options: [["later", "em 30 dias"], ["now", "na hora"]], initial: "later" },
        ],
        compute({ cash, installment, count: installments, monthlyRate, start }) {
          const purchase = { installment, count: installments, startsNow: start === "now" };
          const present = getPresentValue({ ...purchase, rate: monthlyRate / 100 });
          const gap = present - cash;
          const hidden = getHiddenRate({ ...purchase, cash });
          return {
            label: Math.abs(gap) < 0.01 ? "Dá no mesmo" : gap > 0 ? "À vista você economiza" : "Parcelado você economiza",
            value: formatMoney(Math.abs(gap)),
            rows: [
              { label: "Total parcelado", value: formatMoney(installment * installments) },
              { label: "Parcelas em dinheiro de hoje", value: formatMoney(present), hint: "Quanto separar agora, rendendo, para pagar tudo" },
              { label: "Juros embutidos", value: hidden === null ? "Nenhum" : `${percent(hidden)} ao mês` },
            ],
            note: "Vale para quem tem o valor à vista guardado e vai deixar rendendo. Use o rendimento já sem imposto.",
          };
        },
      },
      {
        key: "loan", title: "Financiamento", summary: "Compara Price com SAC e mostra o efeito de amortizar.",
        fields: [
          money("amount", "Valor financiado", { min: 0.01 }),
          rate("annual", "Juros ao ano", { initial: "12" }),
          count("months", "Prazo", "meses", { initial: "360", min: 1, max: monthsLimit }),
          money("extra", "Pagamento extra por mês", { initial: "0" }),
        ],
        compute({ amount, annual, months, extra }) {
          const { price, sac, withExtra } = compareLoans({ amount, rate: toMonthlyRate(annual), months, extra });
          return {
            label: "Parcela fixa (Price)", value: formatMoney(price.installment),
            rows: [
              { label: "Juros no Price", value: formatMoney(price.interest), tone: "expense-text" },
              { label: "Parcela no SAC", value: formatMoney(sac.first), hint: `Cai até ${formatMoney(sac.last)}` },
              { label: "Juros no SAC", value: formatMoney(sac.interest), tone: "expense-text" },
              ...(extra > 0 ? [{ label: "Price com pagamento extra", value: formatMonths(withExtra.months), hint: `Economiza ${formatMoney(Math.max(price.interest - withExtra.interest, 0))} em juros` }] : []),
            ],
            note: "Seguros, taxas e correção pela TR não entram, então a parcela do banco fica um pouco maior.",
          };
        },
      },
    ],
  },
];

export const allTools = toolGroups.flatMap((group) => group.tools);
const resolve = (option, context) => (typeof option === "function" ? option(context) : option);
export const getInitial = (field, context) => String(resolve(field.initial, context) ?? "");
export const getHint = (field, context) => resolve(field.hint, context) || null;

/** Valida os campos e faz a conta. Sem tudo o que é obrigatório, diz o que falta. */
export function runTool(tool, texts) {
  const values = {};
  const missing = [];
  for (const field of tool.fields) {
    const text = texts[field.key] ?? "";
    if (field.options) {
      values[field.key] = text;
      continue;
    }
    if (text === "" || text === "-") {
      values[field.key] = null;
      if (!field.optional) missing.push(field.label);
      continue;
    }
    const value = Number(text);
    if (field.min !== undefined && value < field.min) return { error: `${field.label}: informe ${field.decimals === 0 ? `pelo menos ${field.min}` : "um valor maior que zero"}.` };
    if (field.max !== undefined && value > field.max) return { error: `${field.label}: o máximo é ${field.max} ${field.suffix}.` };
    values[field.key] = value;
  }
  if (missing.length > 0) return { missing };
  return tool.compute(values) ?? { missing: [] };
}
