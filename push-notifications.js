(() => {
  "use strict";
  const CFG = window.HARVESTHOME_CONFIG || {};
  const PUBLIC_KEY = String(CFG.PUSH_VAPID_PUBLIC_KEY || "").trim();
  const SUPABASE_URL = CFG.SUPABASE_URL;
  const ANON_KEY = CFG.SUPABASE_ANON_KEY;
  const DISMISSED = "hh_push_prompt_dismissed_v1";
  let client = null;
  let currentUser = null;

  function b64ToBytes(value) {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
    const raw = atob(padded);
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
  function el(tag, attrs = {}, text = "") {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (text) node.textContent = text;
    return node;
  }
  function showMessage(message, error = false) {
    let box = document.getElementById("hh-push-status");
    if (!box) {
      box = el("div", { id: "hh-push-status", role: "status", "aria-live": "polite" });
      document.body.appendChild(box);
    }
    box.textContent = message;
    box.style.cssText = "position:fixed;z-index:10001;bottom:16px;left:16px;right:16px;max-width:520px;margin:auto;padding:12px 16px;border-radius:10px;background:" + (error ? "#8b1e1e" : "#176b3b") + ";color:#fff;font:14px/1.5 system-ui;box-shadow:0 5px 22px #0003";
    clearTimeout(box._timer);
    box._timer = setTimeout(() => box.remove(), 6500);
  }
  function promptCard() {
    if (document.getElementById("hh-push-card") || sessionStorage.getItem(DISMISSED)) return;
    const card = el("aside", { id: "hh-push-card", "aria-label": "HarvestHome notifications" });
    card.style.cssText = "position:fixed;z-index:9998;right:14px;bottom:14px;width:min(370px,calc(100vw - 28px));padding:17px;border:1px solid #d7e6da;border-radius:15px;background:#fff;color:#173b28;box-shadow:0 8px 32px #0002;font:14px/1.5 system-ui";
    const title = el("strong", {}, "🔔 Stay connected with HarvestHome");
    title.style.cssText = "display:block;font-size:16px;margin-bottom:5px";
    const desc = el("p", {}, "Get useful alerts about chats, enquiries and your listings, even when you are not browsing. You are always in control.");
    desc.style.margin = "0 0 12px";
    const actions = el("div");
    actions.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
    const enable = el("button", { type: "button" }, "Enable notifications");
    enable.style.cssText = "border:0;border-radius:8px;padding:10px 13px;background:#176b3b;color:#fff;font-weight:700;cursor:pointer";
    const later = el("button", { type: "button" }, "Not now");
    later.style.cssText = "border:1px solid #cbd8ce;border-radius:8px;padding:10px 13px;background:#fff;color:#234;cursor:pointer";
    enable.addEventListener("click", async () => {
      enable.disabled = true;
      try { await subscribe(); card.remove(); }
      catch (error) { showMessage(error.message || "Notifications could not be enabled.", true); enable.disabled = false; }
    });
    later.addEventListener("click", () => { sessionStorage.setItem(DISMISSED, "1"); card.remove(); });
    actions.append(enable, later);
    card.append(title, desc, actions);
    document.body.appendChild(card);
  }
  async function subscribe() {
    if (!currentUser || !client) throw new Error("Please sign in to your HarvestHome account first.");
    if (!PUBLIC_KEY) throw new Error("HarvestHome push notifications are not configured yet. Please try again later.");
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("This browser does not support web push notifications. Try an updated Chrome browser on Android.");
    if (!window.isSecureContext) throw new Error("Notifications require a secure HTTPS connection.");
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Notification permission was not granted. You can change this in your browser settings.");
    const registration = await navigator.serviceWorker.register("/service-worker.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(PUBLIC_KEY) });
    const json = subscription.toJSON();
    const { error } = await client.from("push_subscriptions").upsert({
      user_id: currentUser.id,
      endpoint: json.endpoint,
      subscription: json,
      updated_at: new Date().toISOString()
    }, { onConflict: "endpoint" });
    if (error) throw error;
    sessionStorage.setItem(DISMISSED, "1");
    showMessage("HarvestHome notifications are now enabled on this device. 🧡");
  }
  async function init() {
    if (!SUPABASE_URL || !ANON_KEY || !window.supabase || !window.supabase.createClient) return;
    client = window.supabase.createClient(SUPABASE_URL, ANON_KEY);
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) return;
    currentUser = data.session.user;
    if (PUBLIC_KEY && "Notification" in window && Notification.permission !== "denied") {
      const registration = await navigator.serviceWorker?.getRegistration("/");
      const existing = registration ? await registration.pushManager.getSubscription() : null;
      if (!existing && Notification.permission !== "granted") promptCard();
      else if (existing) sessionStorage.setItem(DISMISSED, "1");
    }
  }
  window.addEventListener("load", () => { init().catch(error => console.warn("HarvestHome push setup:", error)); });
})();
