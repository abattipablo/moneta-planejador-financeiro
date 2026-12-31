import { useEffect, useState } from "react";
import { supabase } from "./supabase";

const maxMonths = 36;
// Meses fechados não mudam, então a mesma consulta vale até fechar o app.
const requests = new Map();

function load(key) {
  if (!requests.has(key)) {
    requests.set(key, supabase.functions.invoke("benchmark-data", { body: { months: key.split(",") } }).then(({ data, error }) => {
      if (error || !data?.series) throw new Error("Referências indisponíveis.");
      return data.series;
    }).catch((error) => {
      requests.delete(key);
      throw error;
    }));
  }
  return requests.get(key);
}

/** CDI, IPCA, Ibovespa e IFIX nos meses fechados da carteira. */
export function useBenchmarks(rows) {
  const key = rows.slice(0, maxMonths).map((row) => row.end.slice(0, 7)).join(",");
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const request = `${key}|${attempt}`;

  useEffect(() => {
    if (!key) return undefined;
    let isActive = true;
    load(key).then((series) => { if (isActive) setResult({ request, series }); })
      .catch(() => { if (isActive) setResult({ request, failed: true }); });
    return () => { isActive = false; };
  }, [key, request]);

  const current = result?.request === request ? result : null;
  return { series: current?.series ?? null, failed: Boolean(current?.failed), loading: key !== "" && !current, retry: () => setAttempt((value) => value + 1) };
}
