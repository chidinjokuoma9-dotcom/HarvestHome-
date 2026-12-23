import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) {
      return json({ error: "Sign in is required.", code: "AUTH_REQUIRED" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) {
      console.error("Domains payment initializer is missing Supabase configuration.");
      return json({ error: "Domain checkout is temporarily unavailable." }, 503);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return json({ error: "Your session is invalid. Please sign in again.", code: "INVALID_SESSION" }, 401);
    }

    // Deliberately fail closed. The GO54 availability/quote API has not yet
    // been confirmed, so there is no trusted server-side price snapshot to pay.
    // Do not accept an amount, domain, quote, or payment reference from a client.
    // This endpoint performs no database writes and makes no Paystack/GO54 calls.
    console.info("Domain checkout requested while provider quote integration is disabled.", {
      userId: user.id,
    });
    return json({
      error: "HarvestHome Domains checkout is not open yet. Domain availability and pricing are still being connected safely.",
      code: "DOMAIN_CHECKOUT_NOT_READY",
    }, 503);
  } catch (error) {
    console.error("Domains payment initialization failed safely:", error);
    return json({ error: "Domain checkout is temporarily unavailable." }, 503);
  }
});
