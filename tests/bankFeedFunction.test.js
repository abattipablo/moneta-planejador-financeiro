import assert from "node:assert/strict";
import test from "node:test";
import { createBankFeedHandler } from "../supabase/functions/bank-feed/handler.ts";

const env = { SUPABASE_URL: "https://db.test", SUPABASE_ANON_KEY: "anon", MONETA_OWNER_EMAIL: "Dono@teste.com", MONETA_ACCESS_TOKEN: "segredo", MONETA_API_URL: "https://api.test/" };
const request = () => new Request("https://fn.test", { method: "POST", headers: { Authorization: "Bearer jwt" } });

async function call({ user = { email: "dono@teste.com", email_confirmed_at: "2026-01-01" }, api = () => Response.json({ accounts: [] }), values = env } = {}) {
  const calls = [];
  const response = await createBankFeedHandler(values, async (url, options) => {
    calls.push([url, options.headers.Authorization]);
    return url.startsWith("https://db.test") ? (user ? Response.json(user) : new Response("", { status: 401 })) : api();
  })(request());
  return { status: response.status, body: await response.json(), calls };
}

test("entrega o extrato só ao dono, sem repassar o login dele para a API", async () => {
  const { status, body, calls } = await call();
  assert.equal(status, 200);
  assert.deepEqual(body, { accounts: [] });
  assert.deepEqual(calls, [["https://db.test/auth/v1/user", "Bearer jwt"], ["https://api.test/v1/bank-feed", "Bearer segredo"]]);
});

test("outro usuário, e-mail não confirmado, sem login ou sem configuração nunca chega à API", async () => {
  const cases = [
    [{ user: { email: "outro@teste.com", email_confirmed_at: "2026-01-01" } }, 403],
    [{ user: { email: "dono@teste.com", email_confirmed_at: null } }, 403],
    [{ user: null }, 401],
    [{ values: { ...env, MONETA_OWNER_EMAIL: "" } }, 503],
    [{ values: { ...env, MONETA_API_URL: "http://api.test" } }, 503],
  ];
  for (const [options, expected] of cases) {
    const { status, calls } = await call(options);
    assert.equal(status, expected);
    assert.ok(!calls.some(([url]) => url.includes("api.test")));
  }
});

test("explica as falhas sem expor o segredo", async () => {
  const recusado = await call({ api: () => Response.json({ error: "unauthorized" }, { status: 401 }) });
  assert.equal(recusado.status, 502);
  assert.match(recusado.body.error, /recusou o token/);
  const fora = await call({ api: () => { throw new Error("segredo"); } });
  assert.doesNotMatch(JSON.stringify(fora.body), /segredo/);
  assert.equal((await call({ api: () => new Response("<html>") })).status, 502);
});

test("consulta os investimentos quando o app pede", async () => {
  const urls = [];
  const response = await createBankFeedHandler(env, async (url) => {
    urls.push(url);
    return url.startsWith("https://db.test")
      ? Response.json({ email: "dono@teste.com", email_confirmed_at: "2026-01-01" })
      : Response.json({ investments: [] });
  })(new Request("https://fn.test", { method: "POST", body: JSON.stringify({ resource: "investments" }) }));
  assert.equal(response.status, 200);
  assert.equal(urls[1], "https://api.test/v1/bank-investments");
});
