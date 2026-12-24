import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

/**
 * Um item guardado no perfil da conta, que vale em qualquer aparelho.
 * `initial` é o que este aparelho tinha antes: sobe para a conta se ela ainda não tiver nada.
 */
export function useProfileItem(user, name, initial = null) {
  const userId = user?.id;
  const [state, setState] = useState(null);
  const latest = useRef(null);
  const initialRef = useRef(initial);

  const accept = useCallback((id, value) => {
    const text = JSON.stringify([id, value ?? null]);
    if (latest.current === text) return;
    latest.current = text;
    // A versão muda só quando o conteúdo muda, para os formulários saberem que precisam recarregar.
    setState((current) => ({ userId: id, value, version: (current?.version ?? 0) + 1 }));
  }, []);

  /** Devolve a mensagem de erro ou null. */
  const save = useCallback(async (value) => {
    try {
      const { data, error } = await supabase.auth.updateUser({ data: { [name]: value } });
      if (error) throw error;
      latest.current = JSON.stringify([data.user.id, value ?? null]);
      setState((current) => ({ userId: data.user.id, value, version: current?.version ?? 0 }));
      return null;
    } catch {
      return "Não foi possível salvar agora. Confira a internet e tente de novo.";
    }
  }, [name]);

  useEffect(() => {
    if (!userId) return undefined;
    let isActive = true;
    async function load() {
      // A sessão salva no aparelho pode estar desatualizada, por isso o perfil é lido de novo.
      const { data } = await supabase.auth.getUser();
      if (!isActive || data?.user?.id !== userId) return;
      const saved = data.user.user_metadata?.[name];
      const local = initialRef.current?.(userId);
      if (saved === undefined && local) {
        accept(userId, local);
        await save(local);
      } else accept(userId, saved ?? null);
    }
    const reload = () => document.visibilityState === "visible" && load().catch(() => {});
    load().catch(() => {});
    document.addEventListener("visibilitychange", reload);
    return () => {
      isActive = false;
      document.removeEventListener("visibilitychange", reload);
    };
  }, [accept, name, save, userId]);

  const current = state?.userId === userId ? state : null;
  return { value: current ? current.value : user?.user_metadata?.[name] ?? null, version: current?.version ?? 0, save };
}
