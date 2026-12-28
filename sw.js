/* HarvestHome PWA lifecycle worker.
 * Deliberately does not intercept fetches or cache app/API responses.
 * This lets the browser use the normal network and prevents stale app data.
 */
self.addEventListener("install", function () {
  self.skipWaiting();
});
self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});
