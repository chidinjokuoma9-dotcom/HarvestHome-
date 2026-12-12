import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SITE_ORIGIN = "https://harvesthome.ng";
const cors = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json"
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST requests only." }, 405);
  const origin = req.headers.get("origin");
  if (origin && !["https://harvesthome.ng", "https://www.harvesthome.ng"].includes(origin)) {
    return reply({ error: "Request origin is not allowed." }, 403);
  }
  try {
    const body = await req.json();
    const orderId = String(body.order_id || "").trim();
    const reference = String(body.reference || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(orderId) || !reference || reference.length > 100) {
      throw new Error("The payment reference or order ID is invalid.");
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!supabaseUrl || !serviceKey || !paystackSecret) throw new Error("The payment verification service is not configured.");

    const db = createClient(supabaseUrl, serviceKey);
    const { data: order, error: orderError } = await db.from("storefront_link_orders")
      .select("id,email,amount,currency,payment_reference,payment_status,order_status")
      .eq("id", orderId).eq("payment_reference", reference).maybeSingle();
    if (orderError) throw orderError;
    if (!order) throw new Error("This payment does not match a HarvestHome storefront request.");

    const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
      headers: { Authorization: "Bearer " + paystackSecret }
    });
    const verified = await response.json();
    if (!response.ok || !verified.status) throw new Error(verified.message || "Paystack verification failed.");
    const tx = verified.data;
    if (String(tx.reference) !== reference || Number(tx.amount) !== Number(order.amount) ||
        String(tx.currency).toUpperCase() !== String(order.currency).toUpperCase() ||
        String(tx.metadata?.storefront_link_order_id || "") !== order.id) {
      throw new Error("The Paystack transaction does not match this ₦5,150 storefront request.");
    }
    if (String(tx.customer?.email || "").toLowerCase() !== String(order.email).toLowerCase()) {
      throw new Error("The payer email does not match the storefront request.");
    }
    if (tx.status !== "success") return reply({ success: false, status: tx.status || "pending" });

    const paidAt = tx.paid_at || new Date().toISOString();
    const { error: updateError } = await db.from("storefront_link_orders").update({
      payment_status: "success", paid_at: paidAt, order_status: order.order_status === "published" ? "published" : "paid_pending_review", updated_at: new Date().toISOString()
    }).eq("id", order.id).eq("payment_reference", reference);
    if (updateError) throw updateError;

    return reply({ success: true, status: "success", order_status: "paid_pending_review", message: "Payment verified. Your storefront link is now awaiting HarvestHome review before publication." });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Payment verification failed." }, 400);
  }
});
