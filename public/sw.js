// Só recebe avisos. Não guarda páginas, para o app abrir sempre na versão mais nova.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Sem conteúdo legível, mostra o aviso genérico.
  }
  event.waitUntil(self.registration.showNotification(message.title ?? "Moneta", {
    body: message.body ?? "Há uma novidade no seu app.",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    lang: "pt-BR",
    tag: message.tag,
    data: { page: message.page },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const page = event.notification.data?.page;
  const url = new URL(page ? `/?pagina=${encodeURIComponent(page)}` : "/", self.location.origin).href;
  event.waitUntil((async () => {
    const [client] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!client) return self.clients.openWindow(url);
    try {
      return await (await client.navigate(url)).focus();
    } catch {
      return self.clients.openWindow(url);
    }
  })());
});
