const reais = (options) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", ...options });
const moneyFormatter = reais();
const smallPriceFormatter = reais({ maximumSignificantDigits: 4 });
const percentFormatter = new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compactFormatter = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const quantityFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 });

export const formatMoney = (value) => moneyFormatter.format(value);
// Moedas que valem frações de centavo apareceriam como R$ 0,00.
export const formatPrice = (value) => (value > 0 && value < 0.1 ? smallPriceFormatter : moneyFormatter).format(value);
export const formatPercent = (value) => (Number.isFinite(value) ? percentFormatter.format(value) : "—");
export const formatCompact = (value) => compactFormatter.format(value);
export const formatQuantity = (value) => quantityFormatter.format(value);
export const formatDate = (date) => date?.split("-").reverse().join("/") || "—";
/** "2026-12" vira "12/26" e "2026" continua "2026". */
export const formatMonth = (key) => (key.length > 4 ? `${key.slice(5, 7)}/${key.slice(2, 4)}` : key);
export const getTone = (value) => (!Number.isFinite(value) || value === 0 ? "" : value < 0 ? "expense-text" : "income-text");
