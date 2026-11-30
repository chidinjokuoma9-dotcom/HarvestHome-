import { createClient } from "npm:@supabase/supabase-js@2";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") || "";
const FROM_EMAIL = Deno.env.get("NEWSLETTER_FROM_EMAIL") || "HarvestHome <support@harvesthome.ng>";
const SITE = "https://harvesthome.ng";
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const cors = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const json = (data: unknown, status=200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const hash = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,"0")).join("");
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,"0")).join("");
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
async function sendEmail(to: string, subject: string, html: string, text: string) {
  if (!RESEND_KEY) throw new Error("Newsletter email delivery is not configured. Add RESEND_API_KEY to Supabase Edge Function secrets.");
  const response = await fetch("https://api.resend.com/emails", { method:"POST", headers:{ Authorization:"Bearer "+RESEND_KEY, "Content-Type":"application/json" }, body:JSON.stringify({ from:FROM_EMAIL, to:[to], subject, html, text }) });
  if (!response.ok) throw new Error("Email provider rejected a message ("+response.status+").");
  return await response.json();
}
async function staffUser(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const jwt = auth.replace(/^Bearer\s+/i,"");
  if (!jwt) throw new Error("Sign in as an Admin to continue.");
  const userClient = createClient(SUPABASE_URL, ANON_KEY, { auth:{persistSession:false,autoRefreshToken:false} });
  const { data, error } = await userClient.auth.getUser(jwt);
  if (error || !data.user) throw new Error("Your session has expired. Please sign in again.");
  const { data: profile } = await admin.from("profiles").select("role").eq("id",data.user.id).maybeSingle();
  if (profile?.role !== "Admin") throw new Error("Only a HarvestHome Admin can manage newsletter subscribers or send editions.");
  return data.user;
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  if (req.method !== "POST") return json({error:"Method not allowed."},405);
  if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) return json({error:"Newsletter service is not configured."},500);
  if (req.headers.get("Origin") && req.headers.get("Origin") !== SITE) return json({error:"Origin not allowed."},403);
  let input: Record<string,unknown>;
  try { input = await req.json(); } catch { return json({error:"Invalid request."},400); }
  const action = String(input.action||"");
  try {
    if (action === "subscribe") {
      const email = String(input.email||"").trim().toLowerCase();
      const firstName = String(input.first_name||"").trim().slice(0,80);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length>254) return json({error:"Enter a valid email address."},400);
      if (input.consent !== true) return json({error:"Please confirm that you want to receive the HarvestHome newsletter."},400);
      const {data:existing} = await admin.from("newsletter_subscribers").select("id,status,updated_at,unsubscribe_token_hash").eq("email",email).maybeSingle();
      if (existing?.status === "subscribed") return json({ok:true,message:"This email is already subscribed."});
      if (existing?.status === "pending" && Date.now()-new Date(existing.updated_at).getTime()<60000) return json({ok:true,message:"A confirmation email was recently requested. Please check your inbox before requesting another."});
      const confirmToken=token(), unsubToken=existing?.id ? null : token();
      const row:any={email,first_name:firstName,status:"pending",consented_at:new Date().toISOString(),confirmed_at:null,unsubscribed_at:null,confirm_token_hash:await hash(confirmToken),confirm_token_expires_at:new Date(Date.now()+24*60*60*1000).toISOString(),updated_at:new Date().toISOString()};
      row.unsubscribe_token_hash=existing?.unsubscribe_token_hash || await hash(unsubToken || token());
      const {data:saved,error}=await admin.from("newsletter_subscribers").upsert(row,{onConflict:"email",ignoreDuplicates:false}).select("id").single();
      if (error || !saved) { console.error("newsletter signup write failed",error?.message); return json({error:"We could not save your signup. Please try again later."},500); }
      // Re-subscription starts a fresh consent cycle; invalidate unsubscribe links from any previous cycle.
      const {error:clearTokenError}=await admin.from("newsletter_unsubscribe_tokens").delete().eq("subscriber_id",saved.id);
      if(clearTokenError){console.error("newsletter old unsubscribe-token cleanup failed",clearTokenError.message);return json({error:"Your signup was saved, but we could not refresh subscription security. Please contact support."},500);}
      const confirmUrl=SITE+"/newsletter.html?confirm="+encodeURIComponent(confirmToken);
      const html='<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#203329"><h2 style="color:#176b3b">Welcome to HarvestHome Daily Brief</h2><p>Please confirm your email address to receive our weekly news and insights.</p><p><a style="display:inline-block;background:#176b3b;color:white;padding:12px 18px;border-radius:7px;text-decoration:none" href="'+confirmUrl+'">Confirm my subscription</a></p><p>This link expires in 24 hours. If you did not request this, ignore this email.</p><p>HarvestHome NG · <a href="'+SITE+'">harvesthome.ng</a></p></div>';
      try { await sendEmail(email,"Confirm your HarvestHome Daily Brief subscription",html,"Confirm your subscription: "+confirmUrl+"\nThis link expires in 24 hours."); }
      catch(e) { console.error("newsletter confirmation send failed",String(e)); return json({error:"Your signup was saved, but the confirmation email could not be sent. Please try again later."},502); }
      return json({ok:true,message:"Check your inbox for a confirmation link. Please confirm within 24 hours."});
    }
    if (action === "confirm") {
      const raw=String(input.token||""); if(!/^[a-f0-9]{64}$/.test(raw)) return json({error:"This confirmation link is invalid."},400);
      const {data:row}=await admin.from("newsletter_subscribers").select("id,status").eq("confirm_token_hash",await hash(raw)).gt("confirm_token_expires_at",new Date().toISOString()).maybeSingle();
      if(!row) return json({error:"This confirmation link has expired or was already used. Please subscribe again."},400);
      const {error}=await admin.from("newsletter_subscribers").update({status:"subscribed",confirmed_at:new Date().toISOString(),confirm_token_hash:null,confirm_token_expires_at:null,updated_at:new Date().toISOString()}).eq("id",row.id);
      if(error) return json({error:"We could not confirm your subscription. Please try again."},500);
      return json({ok:true,message:"Your subscription is confirmed. Welcome to HarvestHome Daily Brief!"});
    }
    if (action === "unsubscribe") {
      const raw=String(input.token||""); if(!/^[a-f0-9]{64}$/.test(raw)) return json({error:"This unsubscribe link is invalid."},400);
      const {data:tokenRow}=await admin.from("newsletter_unsubscribe_tokens").select("id,subscriber_id").eq("token_hash",await hash(raw)).is("used_at",null).maybeSingle();
      if(!tokenRow) return json({error:"This unsubscribe link is invalid or has already been used."},400);
      const {error:unsubscribeError}=await admin.from("newsletter_subscribers").update({status:"unsubscribed",unsubscribed_at:new Date().toISOString(),confirm_token_hash:null,confirm_token_expires_at:null,updated_at:new Date().toISOString()}).eq("id",tokenRow.subscriber_id);
      if(unsubscribeError) return json({error:"We could not process your request. Please try again."},500);
      const {error:consumeError}=await admin.from("newsletter_unsubscribe_tokens").update({used_at:new Date().toISOString()}).eq("id",tokenRow.id);
      if(consumeError) console.error("newsletter unsubscribe token consumption failed",consumeError.message);
      return json({ok:true,message:"You have been unsubscribed from HarvestHome Daily Brief."});
    }
    if (action === "admin_list" || action === "admin_send" || action === "admin_unsubscribe") {
      const user=await staffUser(req);
      if(action==="admin_list"){
        const {data:rows,error}=await admin.from("newsletter_subscribers").select("id,email,first_name,status,created_at,confirmed_at,unsubscribed_at").order("created_at",{ascending:false}).limit(1000);
        if(error) throw new Error("Could not load the subscriber list.");
        return json({ok:true,subscribers:rows||[]});
      }
      if(action==="admin_unsubscribe"){
        const subscriberId=String(input.subscriber_id||"");
        if(!/^[0-9a-f-]{36}$/i.test(subscriberId)) return json({error:"Choose a valid subscriber record."},400);
        const {data:record,error:lookupError}=await admin.from("newsletter_subscribers").select("id,status").eq("id",subscriberId).maybeSingle();
        if(lookupError||!record) return json({error:"Subscriber record not found."},404);
        if(record.status==="unsubscribed") return json({ok:true,message:"This address is already suppressed."});
        const {error:updateError}=await admin.from("newsletter_subscribers").update({status:"unsubscribed",unsubscribed_at:new Date().toISOString(),confirm_token_hash:null,confirm_token_expires_at:null,updated_at:new Date().toISOString()}).eq("id",subscriberId);
        if(updateError) throw new Error("Could not suppress this subscriber.");
        return json({ok:true,message:"Subscriber suppressed from future sends."});
      }
      const subject=String(input.subject||"").trim().slice(0,150);
      const body=String(input.body||"").trim().slice(0,20000);
      if(subject.length<4||body.length<20) return json({error:"Enter a clear subject and newsletter text (at least 20 characters)."},400);
      if(input.confirm_send!==true) return json({error:"Confirm the send action before sending."},400);
      if(!RESEND_KEY) throw new Error("Newsletter email delivery is not configured. Add RESEND_API_KEY to Supabase Edge Function secrets.");
      const {data:rows,error}=await admin.from("newsletter_subscribers").select("id,email").eq("status","subscribed").limit(1000);
      if(error) throw new Error("Could not load confirmed subscribers.");
      if(!rows?.length) return json({error:"There are no confirmed subscribers yet."},400);
      // Keep only token hashes at rest, while issuing a distinct, long-lived unsubscribe link for each edition.
      const tokenRows=rows.map(row=>({subscriber_id:row.id,token_hash:""}));
      const rawTokens=rows.map(()=>token());
      for(let i=0;i<tokenRows.length;i++) tokenRows[i].token_hash=await hash(rawTokens[i]);
      const {error:tokenInsertError}=await admin.from("newsletter_unsubscribe_tokens").insert(tokenRows);
      if(tokenInsertError) throw new Error("Could not prepare secure unsubscribe links. No newsletter emails were sent.");
      let sent=0,failed=0;
      const messages = rows.map((row,index) => {
        const unsubscribeUrl=SITE+"/newsletter.html?unsubscribe="+encodeURIComponent(rawTokens[index]);
        const safeBody=esc(body).replace(/(https:\/\/harvesthome\.ng\/news-story\/[a-z0-9-]+)/gi, '<a href="$1" style="color:#176b3b;text-decoration:underline">Read the full story on HarvestHome</a>').replace(/\r?\n/g,"<br>");
        const html='<div style="font-family:Arial,sans-serif;max-width:680px;margin:auto;color:#203329;line-height:1.65"><div style="background:#176b3b;padding:20px;color:white"><strong>HarvestHome Daily Brief</strong></div><main style="padding:22px"><h1 style="font-size:24px">'+esc(subject)+'</h1><p>'+safeBody+'</p><hr><p style="font-size:13px;color:#68766c">You are receiving this because you subscribed to HarvestHome Daily Brief.</p><p style="font-size:13px"><a href="'+unsubscribeUrl+'">Unsubscribe</a> · <a href="'+SITE+'">HarvestHome</a></p></main></div>';
        return {from:FROM_EMAIL,to:[row.email],subject,html,text:body+"\\n\\nUnsubscribe: "+unsubscribeUrl};
      });
      for(let i=0;i<messages.length;i+=100){
        const chunk=messages.slice(i,i+100);
        try{
          const response=await fetch("https://api.resend.com/emails/batch",{method:"POST",headers:{Authorization:"Bearer "+RESEND_KEY,"Content-Type":"application/json","Idempotency-Key":"harvesthome-newsletter-"+crypto.randomUUID()},body:JSON.stringify(chunk)});
          if(!response.ok){failed+=chunk.length;console.error("newsletter batch rejected",response.status);continue;}
          const result=await response.json();
          const count=Array.isArray(result.data)?result.data.length:chunk.length;
          sent+=Math.min(count,chunk.length);failed+=Math.max(0,chunk.length-count);
        }catch(e){failed+=chunk.length;console.error("newsletter batch failed",String(e));}
      }
      await admin.from("newsletter_send_log").insert({subject,body_text:body,recipient_count:rows.length,sent_count:sent,failed_count:failed,sent_by:user.id});
      return json({ok:true,recipient_count:rows.length,sent_count:sent,failed_count:failed,message:"Newsletter send completed. Review the counts before sending another edition."});
    }
    return json({error:"Unknown newsletter action."},400);
  } catch(e) {
    const message=e instanceof Error?e.message:"The request could not be completed.";
    const status=/Only a HarvestHome Admin|Sign in as an Admin|session has expired/.test(message)?403:500;
    return json({error:message},status);
  }
});
