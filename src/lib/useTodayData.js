import { useEffect, useRef, useState } from "react";
import { callNotify } from "./pushNotifications";

const maxAge = 10 * 60 * 1000;

function readCache(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

/** Variação e notícias dos ativos. Mostra na hora o que já estava salvo e consulta de novo depois de dez minutos. */
export function useTodayData(userId, held) {
  const storageKey = `moneta-today:${userId}`;
  const signature = held.map((item) => item.ticker).sort().join(",");
  const [state, setState] = useState(() => ({ ...readCache(storageKey), error: "" }));
  const [isLoading, setIsLoading] = useState(false);
  const attempted = useRef("");

  async function refresh() {
    if (!signature) return;
    setIsLoading(true);
    try {
      const { news, quotes } = await callNotify({ action: "today" });
      const next = { news, quotes, signature, savedAt: Date.now() };
      setState({ ...next, error: "" });
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Sem espaço no navegador, os dados valem só até fechar a página.
      }
    } catch (error) {
      const text = error.message === "Ação inválida." ? "A função notify publicada no Supabase é antiga. Publique de novo para ver a variação e as notícias." : error.message;
      setState((current) => ({ ...current, error: text }));
    }
    setIsLoading(false);
  }

  useEffect(() => {
    if (attempted.current === signature) return;
    attempted.current = signature;
    const isFresh = state.signature === signature && Date.now() - state.savedAt < maxAge;
    // A consulta começa depois da renderização atual.
    if (!isFresh) Promise.resolve().then(refresh);
  });

  return { error: state.error, isLoading, news: state.news ?? null, quotes: state.quotes ?? null, refresh };
}
