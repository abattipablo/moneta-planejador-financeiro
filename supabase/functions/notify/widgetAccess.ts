// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
type Read = (query: string) => Promise<Row[]>;
type Write = (method: string, query: string, body?: unknown, prefer?: string) => Promise<Response>;

const codeAge = 10 * 60_000;
const maxDevices = 5;
const secretPattern = /^[0-9a-f]{64}$/;
const toHex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const createSecret = () => toHex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (secret: string) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))));

/** Quem pode ler o widget. O código dura dez minutos e vale uma vez; a chave vale até ser desligada. */
export function createWidgetAccess(read: Read, write: Write, clock: () => number) {
  const countDevices = async (userId: string) => (await read(`widget_access?select=id&user_id=eq.${userId}&token_hash=not.is.null`)).length;
  return {
    countDevices,
    async createCode(userId: string) {
      if (await countDevices(userId) >= maxDevices) return null;
      await write("DELETE", `widget_access?user_id=eq.${userId}&code_hash=not.is.null`);
      const code = createSecret();
      await write("POST", "widget_access", { user_id: userId, code_hash: await hash(code), code_expires_at: new Date(clock() + codeAge).toISOString() });
      return code;
    },
    /** Troca o código pela chave em uma única gravação: dois pedidos ao mesmo tempo não ganham duas chaves. */
    async connect(code: unknown) {
      if (typeof code !== "string" || !secretPattern.test(code)) return null;
      const token = createSecret();
      const rows = await (await write("PATCH",
        `widget_access?code_hash=eq.${await hash(code)}&code_expires_at=gt.${new Date(clock()).toISOString()}`,
        { token_hash: await hash(token), code_hash: null, code_expires_at: null }, "return=representation")).json();
      return rows.length === 1 ? token : null;
    },
    async findUser(token: string): Promise<string | null> {
      if (!secretPattern.test(token)) return null;
      return (await read(`widget_access?select=user_id&token_hash=eq.${await hash(token)}`))[0]?.user_id ?? null;
    },
    disconnect: async (token: string) => write("DELETE", `widget_access?token_hash=eq.${await hash(token)}`),
    disconnectAll: (userId: string) => write("DELETE", `widget_access?user_id=eq.${userId}`),
  };
}
