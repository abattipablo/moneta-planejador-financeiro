import { useCallback, useEffect, useState } from "react";
import { getToday, roundMoney } from "./finance";
import { changePriceTarget, readPriceTargets } from "./priceTargets";
import { supabase } from "./supabase";

/** Preços-alvo por código do ativo. Ficam no perfil da conta, então valem em qualquer aparelho. */
export function usePriceTargets(user) {
  const userId = user?.id;
  const [loaded, setLoaded] = useState(null);

  useEffect(() => {
    if (!userId) return undefined;
    let isActive = true;
    // A sessão salva no aparelho pode estar desatualizada, por isso o perfil é lido de novo.
    supabase.auth.getUser().then(({ data }) => {
      if (isActive && data?.user?.id === userId) setLoaded({ userId, items: readPriceTargets(data.user.user_metadata) });
    }).catch(() => {});
    return () => {
      isActive = false;
    };
  }, [userId]);

  /** Salva ou, com preço nulo, remove. Devolve a mensagem de erro ou null. */
  const save = useCallback(async (ticker, price, source = "manual") => {
    try {
      // Parte da versão mais nova para não apagar o que foi salvo em outro aparelho.
      const current = await supabase.auth.getUser();
      if (current.error) throw current.error;
      const target = price === null ? null : { price: roundMoney(price), source, date: getToday() };
      const items = changePriceTarget(readPriceTargets(current.data.user.user_metadata), ticker, target);
      const { error } = await supabase.auth.updateUser({ data: { price_targets: items } });
      if (error) throw error;
      setLoaded({ userId: current.data.user.id, items });
      return null;
    } catch (error) {
      return error.message?.startsWith("Você já tem") ? error.message : "Não foi possível salvar agora. Confira a internet e tente de novo.";
    }
  }, []);

  return { items: loaded && loaded.userId === userId ? loaded.items : readPriceTargets(user?.user_metadata), save };
}
