import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const monthPattern = /^20\d{2}-(0[1-9]|1[0-2])$/;
type Series = Record<string, number>;
type Benchmark = "cdi" | "ipca" | "ibov" | "ifix";
type IndexRow = { day: number; [key: string]: unknown };

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function monthOffset(key: string) {
  return Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1;
}

function previousMonth(key: string) {
  const offset = monthOffset(key) - 1;
  return `${Math.floor(offset / 12)}-${String(offset % 12 + 1).padStart(2, "0")}`;
}

function daysInMonth(key: string) {
  return new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)), 0)).getUTCDate();
}

async function getJson(url: URL | string) {
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json();
}

function monthlyRate(raw: unknown) {
  if (typeof raw !== "string" || !/^-?\d+(?:[.,]\d+)?$/.test(raw)) return null;
  const rate = Number(raw.replace(",", ".")) / 100;
  return Number.isFinite(rate) && rate > -1 ? rate : null;
}

async function fetchCdi(first: string, last: string, allowed: Set<string>): Promise<Series> {
  const url = new URL("https://api.bcb.gov.br/dados/serie/bcdata.sgs.4391/dados");
  url.searchParams.set("formato", "json");
  url.searchParams.set("dataInicial", `01/${first.slice(5)}/${first.slice(0, 4)}`);
  url.searchParams.set("dataFinal", `${daysInMonth(last)}/${last.slice(5)}/${last.slice(0, 4)}`);
  const rows = await getJson(url);
  if (!Array.isArray(rows)) throw new Error("SGS: resposta inesperada");
  const values: Series = {};
  for (const row of rows) {
    const date = typeof row?.data === "string" ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(row.data) : null;
    const rate = monthlyRate(row?.valor);
    if (!date || rate === null) continue;
    const key = `${date[3]}-${date[2]}`;
    if (allowed.has(key)) values[key] = rate;
  }
  return values;
}

async function fetchIpca(first: string, last: string, allowed: Set<string>): Promise<Series> {
  const period = first === last ? first.replace("-", "") : `${first.replace("-", "")}-${last.replace("-", "")}`;
  const rows = await getJson(`https://apisidra.ibge.gov.br/values/t/1737/n1/all/v/63/p/${period}`);
  if (!Array.isArray(rows)) throw new Error("SIDRA: resposta inesperada");
  const values: Series = {};
  for (const row of rows) {
    if (row?.D2C !== "63" || typeof row.D3C !== "string" || !/^\d{6}$/.test(row.D3C)) continue;
    const rate = monthlyRate(row.V);
    const key = `${row.D3C.slice(0, 4)}-${row.D3C.slice(4)}`;
    if (rate !== null && allowed.has(key)) values[key] = rate;
  }
  return values;
}

function closingLevel(rows: IndexRow[], month: string) {
  const field = `rateValue${Number(month.slice(5))}`;
  const lastDay = daysInMonth(month);
  // A série traz os dias de pregão. Se a resposta só tiver valores longe do fim
  // do mês, não use um fechamento parcial no comparativo mensal.
  for (let day = lastDay; day >= lastDay - 7; day -= 1) {
    const raw = rows.find((row) => row?.day === day)?.[field];
    if (typeof raw !== "string" || !/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d+$/.test(raw)) continue;
    const value = Number(raw.replaceAll(".", "").replace(",", "."));
    if (Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

async function fetchB3(index: "IBOV" | "IFIX", months: string[]): Promise<Series> {
  const years = [...new Set(months.flatMap((month) => [month.slice(0, 4), previousMonth(month).slice(0, 4)]))];
  const payloads = await Promise.allSettled(years.map(async (year) => {
    const key = encodeURIComponent(btoa(JSON.stringify({ language: "pt-br", index, year })));
    const data = await getJson(`https://sistemaswebb3-listados.b3.com.br/indexStatisticsProxy/IndexCall/GetPortfolioDay/${key}`);
    if (!Array.isArray(data?.results)) throw new Error("B3: resposta inesperada");
    return [year, data.results as IndexRow[]] as const;
  }));
  const rowsByYear = new Map(payloads.flatMap((payload) => payload.status === "fulfilled" ? [payload.value] : []));
  const values: Series = {};
  for (const month of months) {
    const prior = previousMonth(month);
    const start = closingLevel(rowsByYear.get(prior.slice(0, 4)) ?? [], prior);
    const end = closingLevel(rowsByYear.get(month.slice(0, 4)) ?? [], month);
    if (start !== null && end !== null) values[month] = end / start - 1;
  }
  return values;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return respond({ error: "Método não permitido." }, 405);
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return respond({ error: "Corpo da solicitação inválido." }, 400);
  }
  const currentMonth = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date());
  const requested = (input as { months?: unknown } | null)?.months;
  if (!Array.isArray(requested) || !requested.length || requested.length > 36
    || requested.some((key) => typeof key !== "string" || !monthPattern.test(key) || key >= currentMonth)) {
    return respond({ error: "Informe de 1 a 36 meses fechados." }, 400);
  }
  const months = [...new Set<string>(requested)].sort();
  const first = months[0];
  const last = months[months.length - 1];
  if (monthOffset(last) - monthOffset(first) > 35) {
    return respond({ error: "O intervalo deve ter até 36 meses." }, 400);
  }

  const allowed = new Set(months);
  const sources: [Benchmark, Promise<Series>][] = [
    ["cdi", fetchCdi(first, last, allowed)], ["ipca", fetchIpca(first, last, allowed)],
    ["ibov", fetchB3("IBOV", months)], ["ifix", fetchB3("IFIX", months)],
  ];
  const responses = await Promise.allSettled(sources.map(([, promise]) => promise));
  const series = Object.fromEntries(sources.map(([key], index) => {
    const response = responses[index];
    return [key, response.status === "fulfilled" ? response.value : {}];
  }));
  return respond({ series });
});
