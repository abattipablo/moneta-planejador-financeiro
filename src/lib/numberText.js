/**
 * Os campos de número guardam o valor como texto simples ("1250.5") e mostram no formato
 * brasileiro ("1.250,5"). O texto preserva o que ainda está sendo digitado, como "1250.".
 */
export function toDisplay(value) {
  const text = String(value ?? "");
  if (text === "" || text === "-") return text;
  const [whole, fraction] = text.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${text.startsWith("-") ? "-" : ""}${grouped}${fraction === undefined ? "" : `,${fraction}`}`;
}

export function fromDisplay(text, { decimals = 2, allowNegative = false, isPasted = false } = {}) {
  let clean = String(text).replace(/[^\d.,-]/g, "");
  const isNegative = allowNegative && clean.startsWith("-");
  clean = clean.replaceAll("-", "");
  // O ponto digitado no fim vale como vírgula: é a tecla que alguns teclados oferecem.
  if (!clean.includes(",") && clean.endsWith(".")) clean = `${clean.slice(0, -1)},`;
  // "1250.75" colado de outro lugar já vem com ponto decimal.
  if (isPasted && /^\d+\.(\d{1,2}|\d{4,})$/.test(clean)) clean = clean.replace(".", ",");
  const [whole, ...rest] = clean.replaceAll(".", "").split(",");
  const digits = whole.replace(/^0+(?=\d)/, "").slice(0, 13);
  const sign = isNegative ? "-" : "";
  if (decimals === 0 || rest.length === 0) return `${sign}${digits}`;
  return `${sign}${digits || "0"}.${rest.join("").slice(0, decimals)}`;
}
