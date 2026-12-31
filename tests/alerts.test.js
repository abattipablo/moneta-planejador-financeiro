import assert from "node:assert/strict";
import test from "node:test";
import { findAlerts, groupAlerts, readAlertSettings } from "../src/lib/alerts.js";
import { addUpcomingPayouts } from "../supabase/functions/market-data/sources.ts";
import { createVapidKeys, encrypt, fromBase64Url, isPushService, sendPush, toBase64Url } from "../supabase/functions/notify/push.ts";

const today = "2026-12-24";

test("avisa alvo atingido e rearma quando o preço se afasta", () => {
  const targets = { AAAA3: { price: 10 }, BBBB3: { price: 10 }, CCCC3: { price: 10 }, DDDD3: { price: 10 } };
  const result = findAlerts({ today, targets, prices: { AAAA3: 10, BBBB3: 10.1, CCCC3: 11 } });
  assert.deepEqual(result.alerts.map((item) => item.key), ["target:AAAA3:10"]);
  assert.deepEqual(result.rearmed, ["target:CCCC3:10"]);
});

test("avisa provento só com data publicada", () => {
  const item = (id, paymentDate, extra) => ({ id, assetLabel: id, paymentDate, comDate: "2026-12-01", amount: 5, source: "market", isEstimatedDate: false, ...extra });
  const { alerts } = findAlerts({ today, dividends: [
    item("hoje", today), item("depois", "2026-12-30"), item("passou", "2026-12-20"),
    item("palpite", today, { isEstimatedDate: true }), item("banco", today, { source: "saved" }),
  ] });
  assert.deepEqual(alerts.map((alert) => alert.key), ["paid:hoje", "announced:depois"]);
});

test("avisa fatura perto do vencimento e orçamento em 80% e 100%", () => {
  const card = (id, due, paid = 0) => ({ id, name: id, type: "Cartão de crédito", bankInfo: { bills: [{ due, total: 10000, paid }] } });
  const spend = (category, value, date = today) => ({ category, value, date, type: "expense" });
  const { alerts } = findAlerts({
    today, accounts: [card("a", today), card("b", "2026-12-27"), card("c", "2026-12-28"), card("d", today, 10000)],
    budgets: ["Lazer", "Moradia", "Saúde"].map((category) => ({ category, month: "2026-12-01", limitAmount: 100 })),
    transactions: [spend("Lazer", 80), spend("Moradia", 100), spend("Saúde", 79), spend("Saúde", 50, "2026-11-30")],
  });
  assert.deepEqual(alerts.map((item) => item.key), ["bill:a:2026-12-24:today", "bill:b:2026-12-27:soon", "budget:2026-12:Lazer:80", "budget:2026-12:Moradia:100"]);
});

test("junta avisos do mesmo assunto", () => {
  const { alerts } = findAlerts({ today, targets: Object.fromEntries("ABCDEFG".split("").map((letter) => [`${letter}AAA3`, { price: 10 }])),
    prices: Object.fromEntries("ABCDEFG".split("").map((letter) => [`${letter}AAA3`, 9])) });
  const [group, ...others] = groupAlerts(alerts);
  assert.equal(others.length, 0);
  assert.equal(group.title, "7 ativos no seu preço-alvo");
  assert.match(group.body, /e mais 2$/);
  assert.equal(group.keys.length, 7);
  assert.deepEqual(readAlertSettings({ bills: false }), {
    targets: true, dividends: true, bills: false, budgets: true, digestMorning: true, digestEvening: true, digestWeekly: true,
  });
});

test("proventos a pagar usam a data publicada e os antigos ficam iguais", async () => {
  const html = `<tr><td>16/11/2026</td><td>1,0561</td><td>JRS CAP PROPRIO</td><td>27/01/2027</td><td>1</td></tr>
    <tr><td>14/08/2026</td><td>0,3</td><td>DIVIDENDO</td><td>26/11/2026</td><td>1</td></tr>`;
  const old = (comDate) => ({ comDate, exDate: null, payDate: null, amount: 1, kind: "" });
  const found = [{ ticker: "TEST3", dividends: [old("2026-11-13"), old("2026-08-14")] }];
  await addUpcomingPayouts(async () => new Response(html), found, [{ ticker: "TEST3", type: "Ações" }], today);
  assert.deepEqual(found[0].dividends.map((item) => [item.comDate, item.payDate, item.amount, item.kind]),
    [["2026-08-14", null, 1, ""], ["2026-11-16", "2027-01-27", 1.0561, "JCP"]]);
  await addUpcomingPayouts(async () => { throw new Error("fora"); }, found, [{ ticker: "TEST3", type: "Ações" }], today);
  assert.equal(found[0].dividends.length, 2);
});

test("cifra igual ao exemplo oficial da RFC 8291", async () => {
  const publicKey = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const raw = fromBase64Url(publicKey);
  const jwk = { kty: "EC", crv: "P-256", x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)) };
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const keys = {
    publicKey: await crypto.subtle.importKey("jwk", jwk, curve, true, []),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, curve, true, ["deriveBits"]),
  };
  const target = { endpoint: "", auth: "BTBZMqHH6r4Tts7J_aSIgg", p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4" };
  const sealed = await encrypt("When I grow up, I want to be a watermelon", target, { keys, salt: fromBase64Url("DGv6ra1nlYgDCS1FRnbzlw") });
  assert.equal(toBase64Url(sealed), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("só envia para serviços de aviso conhecidos", async () => {
  assert.equal(isPushService("https://fcm.googleapis.com/fcm/send/x"), true);
  for (const url of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.exemplo.com/x", "https://127.0.0.1/x", "nada"]) assert.equal(isPushService(url), false);
  const keys = await createVapidKeys();
  const device = { endpoint: "https://fcm.googleapis.com/fcm/send/x", auth: "BTBZMqHH6r4Tts7J_aSIgg", p256dh: keys.publicKey };
  const send = (status) => sendPush(async (_url, init) => {
    assert.match(init.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    return new Response(null, { status });
  }, device, keys, { title: "x" });
  assert.deepEqual([await send(201), await send(410), await send(500)], ["sent", "gone", "failed"]);
});
