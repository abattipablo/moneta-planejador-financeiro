import { supabase } from "./supabase";

const isSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export async function callNotify(body) {
  const { data, error } = await supabase.functions.invoke("notify", { body });
  if (!error) return data;
  let message = "Os avisos não responderam agora. Tente de novo em alguns minutos.";
  if (error.context?.status === 404) message = "A função notify ainda não foi publicada no Supabase.";
  else {
    try {
      message = (await error.context.json()).error ?? message;
    } catch {
      // Sem corpo legível, fica a mensagem padrão.
    }
  }
  throw new Error(message);
}

async function getSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return await registration?.pushManager.getSubscription() ?? null;
}

/** "on", "off", "blocked" (o navegador recusou), "install" (iPhone fora da tela de início) ou "unsupported". */
export async function getPushStatus() {
  if (!isSupported()) return isApple() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const subscription = await getSubscription();
  if (!subscription || Notification.permission !== "granted") return "off";
  const { data, error } = await supabase.from("push_subscriptions").select("endpoint").eq("endpoint", subscription.endpoint);
  if (error) throw new Error("Não consegui conferir os avisos. Confira a internet e tente de novo.");
  return data.length > 0 ? "on" : "off";
}

export async function enablePush() {
  // O pedido de permissão precisa vir logo depois do toque, antes de qualquer consulta.
  if (await Notification.requestPermission() !== "granted") return getPushStatus();
  const { publicKey } = await callNotify({ action: "key" });
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  // Uma inscrição antiga pode ter sido criada com outra chave.
  await (await pushManager.getSubscription())?.unsubscribe();
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  const { endpoint, keys } = subscription.toJSON();
  const { error } = await supabase.from("push_subscriptions")
    .upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: "user_id,endpoint" });
  if (error) {
    await subscription.unsubscribe();
    throw new Error("Não foi possível salvar este aparelho. Tente de novo.");
  }
  return "on";
}

export async function disablePush() {
  const subscription = await getSubscription();
  if (!subscription) return;
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", subscription.endpoint);
  if (error) throw new Error("Não foi possível desligar agora. Tente de novo.");
  await subscription.unsubscribe();
}

export async function testPush() {
  await callNotify({ action: "test", endpoint: (await getSubscription())?.endpoint });
}
