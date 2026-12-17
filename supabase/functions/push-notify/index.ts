import webpush from "npm:web-push@3.6.7";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";

const corsHeaders = { "Access-Control-Allow-Origin": "https://harvesthome.ng", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const auth = req.headers.get("authorization") || "";
  if (!serviceKey || auth !== `Bearer ${serviceKey}`) return json({ error: "Unauthorized" }, 401);
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
  const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:support@harvesthome.ng";
  if (!publicKey || !privateKey) return json({ error: "Push delivery is not configured" }, 503);
  let payload: any;
  try { payload = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const record = payload?.record;
  if (payload?.type !== "INSERT" || !record?.user_id || !record?.id) return json({ skipped: true });
  webpush.setVapidDetails(subject, publicKey, privateKey);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: rows, error } = await supabase.from("push_subscriptions").select("id,subscription").eq("user_id", record.user_id);
  if (error) return json({ error: "Could not load push subscriptions" }, 500);
  const message = JSON.stringify({
    title: String(record.title || "HarvestHome").slice(0, 100),
    body: String(record.message || "You have a new update on HarvestHome.").slice(0, 220),
    tag: `harvesthome-${record.id}`,
    url: "/"
  });
  let sent = 0, removed = 0, failed = 0;
  for (const row of rows || []) {
    try {
      await webpush.sendNotification(row.subscription, message, { TTL: 60 * 60 * 12 });
      sent++;
    } catch (error) {
      const status = Number((error as any)?.statusCode || 0);
      if (status === 404 || status === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", row.id);
        removed++;
      } else {
        failed++;
        console.error("Push delivery failed:", status, (error as Error)?.message || "unknown");
      }
    }
  }
  return json({ sent, removed, failed });
});
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
