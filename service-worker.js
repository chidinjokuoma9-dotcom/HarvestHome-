/* HarvestHome Web Push service worker.
 * Kept separate from page code so push events work when the site is closed.
 */
self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { body: event.data ? event.data.text() : "" }; }
  const title = String(payload.title || "HarvestHome");
  const options = {
    body: String(payload.body || "You have a new update on HarvestHome."),
    icon: "/app-icon-192.svg",
    badge: "/app-icon-192.svg",
    tag: String(payload.tag || "harvesthome-update"),
    renotify: false,
    data: { url: safeUrl(payload.url) }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
function safeUrl(value) {
  try {
    const url = new URL(value || "/", self.location.origin);
    return url.origin === self.location.origin ? url.href : self.location.origin + "/";
  } catch { return self.location.origin + "/"; }
}
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clientsList) {
      if (client.url.startsWith(self.location.origin) && "focus" in client) {
        await client.focus();
        if ("navigate" in client && client.url !== target) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
