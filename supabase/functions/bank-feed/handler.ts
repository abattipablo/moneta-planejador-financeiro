type Env = Record<string, string | undefined>;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const messages: Record<number, string> = {
  401: "A API do Moneta Pocket recusou o token. Confira o segredo MONETA_ACCESS_TOKEN no Supabase.",
  404: "A API publicada no Render ainda não tem esta consulta. Publique a versão mais recente dela.",
};

export function createBankFeedHandler(env: Env, http: typeof fetch = fetch) {
  return async (request: Request) => {
    if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);

    const owner = env.MONETA_OWNER_EMAIL?.trim().toLowerCase();
    const token = env.MONETA_ACCESS_TOKEN?.trim();
    const apiUrl = (env.MONETA_API_URL?.trim() || "https://moneta-pocket-api.onrender.com").replace(/\/+$/, "");
    if (!owner || !token) {
      return json({ error: "Falta configurar MONETA_OWNER_EMAIL e MONETA_ACCESS_TOKEN nos segredos do Supabase." }, 503);
    }
    if (!apiUrl.startsWith("https://")) return json({ error: "MONETA_API_URL precisa usar HTTPS." }, 503);

    // Os dados bancários são de uma pessoa só. Qualquer outro usuário do app é recusado.
    const authorization = request.headers.get("Authorization") ?? "";
    let user: { email?: string; email_confirmed_at?: string | null } | null = null;
    try {
      const response = await http(`${env.SUPABASE_URL}/auth/v1/user`, {
        headers: { Authorization: authorization, apikey: env.SUPABASE_ANON_KEY ?? "" },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) user = await response.json();
    } catch {
      return json({ error: "Não foi possível validar o seu acesso. Tente de novo." }, 502);
    }
    if (!user) return json({ error: "Entre na sua conta para consultar o banco." }, 401);
    if (!user.email_confirmed_at || user.email?.toLowerCase() !== owner) {
      return json({ error: "Esta conta não tem acesso aos dados bancários." }, 403);
    }

    const body = await request.json().catch(() => null);
    const wantsInvestments = body?.resource === "investments";
    try {
      // O plano gratuito do Render adormece: a primeira chamada pode demorar cerca de um minuto.
      const response = await http(`${apiUrl}/v1/${wantsInvestments ? "bank-investments" : "bank-feed"}`, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(110_000),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        const error = failure?.error === "pluggy_unconfigured"
          ? "Falta configurar as credenciais da Pluggy na API do Render."
          : messages[response.status] ?? "O banco não respondeu agora. Tente de novo em alguns minutos.";
        return json({ error }, 502);
      }
      const feed = await response.json();
      if (!Array.isArray(wantsInvestments ? feed?.investments : feed?.accounts)) throw new Error("invalid");
      return json(feed);
    } catch {
      return json({ error: "A API bancária não respondeu. Ela pode estar iniciando: tente de novo em um minuto." }, 502);
    }
  };
}
