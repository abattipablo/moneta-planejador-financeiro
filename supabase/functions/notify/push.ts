// Web Push pelos padrões RFC 8291 (cifra do conteúdo) e RFC 8292 (identificação do servidor), só com a criptografia nativa.
export type Subscription = { endpoint: string; p256dh: string; auth: string };
export type VapidKeys = { publicKey: string; privateKey: JsonWebKey };
type Http = (input: string, init?: RequestInit) => Promise<Response>;
type Bytes = Uint8Array<ArrayBuffer>;

const text = new TextEncoder();
const curve = { name: "ECDH", namedCurve: "P-256" };

export const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
export const fromBase64Url = (value: string): Bytes => Uint8Array.from(
  atob(value.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0),
);
const join = (...parts: Uint8Array[]): Bytes => {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
};

async function derive(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** Cifra o texto para um aparelho. `fixed` existe só para conferir com o exemplo oficial nos testes. */
export async function encrypt(message: string, target: Subscription, fixed?: { salt: Bytes; keys: CryptoKeyPair }): Promise<Bytes> {
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const keys = fixed?.keys ?? await crypto.subtle.generateKey(curve, true, ["deriveBits"]) as CryptoKeyPair;
  const devicePublic = fromBase64Url(target.p256dh);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const device = await crypto.subtle.importKey("raw", devicePublic, curve, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: device }, keys.privateKey, 256));
  const secret = await derive(shared, fromBase64Url(target.auth), join(text.encode("WebPush: info\0"), devicePublic, serverPublic), 32);
  const [contentKey, nonce] = await Promise.all([
    derive(secret, salt, text.encode("Content-Encoding: aes128gcm\0"), 16),
    derive(secret, salt, text.encode("Content-Encoding: nonce\0"), 12),
  ]);
  const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(text.encode(message), new Uint8Array([2])));
  // Cabeçalho: sal, tamanho do bloco (4096), tamanho da chave e a chave pública usada.
  return join(salt, new Uint8Array([0, 0, 16, 0, serverPublic.length]), serverPublic, new Uint8Array(sealed));
}

export async function createVapidKeys(): Promise<VapidKeys> {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  return {
    publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey))),
    privateKey: await crypto.subtle.exportKey("jwk", keys.privateKey),
  };
}

async function signVapid(endpoint: string, keys: VapidKeys) {
  const encode = (value: unknown) => toBase64Url(text.encode(JSON.stringify(value)));
  const content = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:push@example.com",
  })}`;
  const key = await crypto.subtle.importKey("jwk", keys.privateKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, text.encode(content));
  return `vapid t=${content}.${toBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

// Só os serviços de aviso dos navegadores: o endereço vem do aparelho e não pode levar a função para outro lugar.
const services = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export function isPushService(endpoint: string) {
  try {
    const { hostname, protocol } = new URL(endpoint);
    return protocol === "https:" && services.some((pattern) => pattern.test(hostname));
  } catch {
    return false;
  }
}

/** Devolve "sent", "gone" (o aparelho cancelou) ou "failed". */
export async function sendPush(http: Http, target: Subscription, keys: VapidKeys, message: unknown): Promise<"sent" | "gone" | "failed"> {
  if (!isPushService(target.endpoint)) return "gone";
  try {
    const response = await http(target.endpoint, {
      method: "POST",
      headers: {
        Authorization: await signVapid(target.endpoint, keys), "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream", TTL: "43200", Urgency: "normal",
      },
      body: await encrypt(JSON.stringify(message), target),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return "sent";
    console.error("push:", new URL(target.endpoint).hostname, response.status);
    return [404, 410].includes(response.status) ? "gone" : "failed";
  } catch (error) {
    console.error("push:", error instanceof Error ? error.message : error);
    return "failed";
  }
}
