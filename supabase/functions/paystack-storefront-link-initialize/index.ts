import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SITE_ORIGIN = "https://harvesthome.ng";
const PRICE_KOBO = 515000;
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

  let orderId: string | null = null;
  try {
    const body = await req.json();
    const clean = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);
    const customerName = clean(body.customer_name, 80);
    const businessName = clean(body.business_name, 120);
    const phone = clean(body.phone, 30);
    const email = clean(body.email, 200).toLowerCase();
    const businessType = clean(body.business_type, 100);
    const storefrontUrl = clean(body.storefront_url, 500);
    const linkPlatform = clean(body.link_platform, 80) || "Paystack Storefront";
    const details = clean(body.details, 1200);

    if (customerName.length < 2 || businessName.length < 2 || phone.replace(/\D/g, "").length < 7 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || businessType.length < 2 ||
        details.length < 5) throw new Error("Please complete all required contact and business details.");
    let parsedUrl: URL;
    try { parsedUrl = new URL(storefrontUrl); } catch { throw new Error("Enter your public business link."); }
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
      throw new Error("Your business link must be a secure https:// public link.");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!supabaseUrl || !serviceKey || !paystackSecret) throw new Error("The payment service is not configured.");

    const db = createClient(supabaseUrl, serviceKey);
    const { data: order, error: insertError } = await db.from("storefront_link_orders").insert({
      customer_name: customerName, business_name: businessName, phone, email,
      business_type: businessType, link_platform: linkPlatform, storefront_url: parsedUrl.toString(), details,
      amount: PRICE_KOBO, currency: "NGN", payment_status: "pending",
      order_status: "awaiting_payment"
    }).select("id").single();
    if (insertError) throw insertError;
    orderId = order.id;

    const reference = "hh-storefront-" + order.id.replaceAll("-", "").slice(0, 18) + "-" + Date.now();
    const callbackUrl = SITE_ORIGIN + "/storefront-link-payment-success.html?order_id=" + encodeURIComponent(order.id);
    const paystack = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: "Bearer " + paystackSecret, "Content-Type": "application/json" },
      body: JSON.stringify({
        email, amount: PRICE_KOBO, currency: "NGN", reference, callback_url: callbackUrl,
        metadata: {
          service: "storefront_link_display",
          storefront_link_order_id: order.id,
          business_name: businessName,
          custom_fields: [
            { display_name: "HarvestHome service", variable_name: "service", value: "Business link display — 12 months" },
            { display_name: "Business", variable_name: "business_name", value: businessName },
            { display_name: "Order ID", variable_name: "storefront_link_order_id", value: order.id }
          ]
        }
      })
    });
    const result = await paystack.json();
    if (!paystack.ok || !result.status || !result.data?.authorization_url) {
      await db.from("storefront_link_orders").update({ payment_status: "failed" }).eq("id", order.id);
      throw new Error(result.message || "Paystack could not initialize the payment.");
    }
    const { error: updateError } = await db.from("storefront_link_orders")
      .update({ payment_reference: result.data.reference }).eq("id", order.id);
    if (updateError) throw updateError;

    return reply({ authorization_url: result.data.authorization_url, reference: result.data.reference, order_id: order.id });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Unable to start payment." }, 400);
  }
});
