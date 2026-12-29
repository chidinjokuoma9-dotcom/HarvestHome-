(() => {
"use strict";
const C = window.HARVESTHOME_CONFIG || { APP_NAME:"HarvestHome", VERSION:"V8", SUPPORTED_COUNTRIES:[{name:"Nigeria",code:"NG",currency:"NGN",symbol:"₦"}], CATEGORIES:["All categories","Houses","Land","Equipment","Farm Produce"], MODES:["All","Sale","Lease"], LOCATIONS:{Nigeria:["All locations"]}, DEFAULT_COUNTRY:"Nigeria", DEFAULT_CURRENCY:"NGN", MAX_IMAGE_FILES:6, MAX_VIDEO_MB:25 };
const SUPPORT_EMAIL = "support@harvesthome.ng";
const HH_APPEARANCE_KEY = "hh_appearance_preference";
function getAppearancePreference(){
  try{
    const saved=localStorage.getItem(HH_APPEARANCE_KEY);
    return ["light","dark","system"].includes(saved)?saved:"light";
  }catch{return "light"}
}
function applyAppearance(preference=getAppearancePreference()){
  const resolved=preference==="system"
    ?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")
    :preference;
  document.documentElement.dataset.hhTheme=resolved;
  if(document.body)document.body.dataset.hhTheme=resolved;
  return resolved;
}
function bindAppearancePreference(){
  const select=$("#appearancePreference");
  if(select){
    select.value=getAppearancePreference();
    select.addEventListener("change",()=>{
      const preference=["light","dark","system"].includes(select.value)?select.value:"light";
      try{localStorage.setItem(HH_APPEARANCE_KEY,preference)}catch{}
      applyAppearance(preference);
    });
  }
}
if(window.matchMedia){
  const appearanceQuery=window.matchMedia("(prefers-color-scheme: dark)");
  const onAppearanceChange=()=>{if(getAppearancePreference()==="system")applyAppearance("system")};
  if(appearanceQuery.addEventListener)appearanceQuery.addEventListener("change",onAppearanceChange);
  else if(appearanceQuery.addListener)appearanceQuery.addListener(onAppearanceChange);
}
applyAppearance();
const sb = (window.supabase && C.SUPABASE_URL && C.SUPABASE_ANON_KEY && C.SUPABASE_URL.startsWith("http")) ? window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY,{auth:{flowType:"implicit",detectSessionInUrl:true,persistSession:true,autoRefreshToken:true}}) : null;
let authUser = null, authProfile = null, passwordRecoveryPending = sessionStorage.getItem("hh_password_reset_pending")==="1" || new URLSearchParams(window.location.search).get("reset")==="1" || window.location.pathname==="/update-password" || /type=recovery/i.test(window.location.search+" "+window.location.hash);
const KEYS = {users:"hh_v4_users",session:"hh_v4_session",favourites:"hh_v4_favourites",enquiries:"hh_v4_enquiries",sellerListings:"hh_v4_seller_listings",country:"hh_v4_country",currency:"hh_v4_currency",reset:"hh_v6_reset_tokens",payments:"hh_v6_payments",notifications:"hh_v8_notifications",notificationReads:"hh_v8_notification_reads",notificationDismissals:"hh_v10_notification_dismissals",rewards:"hh_v9_rewards",recommendations:"hh_v9_recommendations",missedCalls:"hh_v1_pending_missed_calls"};
const DEMO_ADMIN={email:"admin@harvesthome.app",name:"HarvestHome Admin",password:"Admin123!",role:"Admin"};
const V5 = {maxImages:6,maxVideoMB:25};
const mapURL=l=>`https://www.openstreetmap.org/search?query=${encodeURIComponent(`${l.location||""}, ${l.country||""}`)}`;
const readFiles=files=>Promise.all([...files].map(file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve({name:file.name,type:file.type,data:r.result});r.onerror=reject;r.readAsDataURL(file)})));
// Reduce future Storage usage by resizing large listing photos in the browser.
// Keep the original untouched if the browser cannot decode or encode the file.
async function optimizeListingImage(file){
 if(!file||!file.type||!file.type.startsWith("image/")||/image\/(gif|svg\+xml)/i.test(file.type))return file;
 if(file.size<350*1024)return file;
 try{
  const bitmap=await createImageBitmap(file);
  const maxSide=1600,scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
  if(scale===1&&file.size<700*1024){bitmap.close?.();return file;}
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext("2d");
  if(!ctx){bitmap.close?.();return file;}
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",0.82));
  if(!blob||blob.type!=="image/webp"||blob.size>=file.size)return file;
  const base=(file.name||"listing-photo").replace(/\.[^.]+$/," ").trim()||"listing-photo";
  return new File([blob],base+".webp",{type:"image/webp",lastModified:Date.now()});
 }catch(error){console.warn("Listing photo optimization skipped:",error?.message||error);return file;}
}


function getListingMediaPublicUrl(storagePath){
 const value=String(storagePath||"").trim();
 if(!value)return "";
 if(/^https?:\/\//i.test(value))return value;
 if(value.startsWith("imagekit:")){
  const endpoint=String(C.IMAGEKIT_URL_ENDPOINT||"").replace(/\/$/,"");
  const filePath=value.slice("imagekit:".length);
  if(/^https?:\/\//i.test(filePath))return filePath;
  return endpoint?endpoint+(filePath.startsWith("/")?filePath:"/"+filePath):"";
 }
 if(!sb)return "";
 try{return sb.storage.from("listing-media").getPublicUrl(value.replace(/^\/+/,"")).data.publicUrl||""}
 catch(error){console.warn("Listing media URL could not be resolved:",error?.message||error);return ""}
}

const seed = [];

const initialWorkspaceParams=new URLSearchParams(window.location.search);
let savedWorkspace={};try{savedWorkspace=JSON.parse(localStorage.getItem("hh_workspace_resume")||"{}")||{}}catch{}
const state={view:initialWorkspaceParams.get("workspace")==="moderation"?"dashboard":(savedWorkspace.view==="dashboard"?"dashboard":"marketplace"),search:"",sort:"featured",priceMin:"",priceMax:"",country:localStorage.getItem(KEYS.country)||C.DEFAULT_COUNTRY,location:"All locations",category:"All categories",mode:"All",dashboardTab:initialWorkspaceParams.get("workspace")==="moderation"?"moderation":(typeof savedWorkspace.dashboardTab==="string"?savedWorkspace.dashboardTab:"overview"),authMode:"login",payments:[],paymentsSyncError:"",paymentsLastSyncedAt:null,listingModerationLogs:[],paymentsLoading:false,paymentsLoadedCount:0,transactionFilterSeller:{status:"all",range:"all",search:"",service:"all"},transactionFilterAdmin:{status:"all",range:"all",search:"",service:"all"},paymentHistoryHiddenSeller:{featured:false,badges:false,other:false},sharedListing:null,sharedListingChecked:false,newsroomAccess:false,partnerStorefrontAccess:false};
if(savedWorkspace&&typeof savedWorkspace==="object"){
  if(typeof savedWorkspace.search==="string")state.search=savedWorkspace.search;
  if(typeof savedWorkspace.sort==="string")state.sort=savedWorkspace.sort;
  if(typeof savedWorkspace.priceMin==="string")state.priceMin=savedWorkspace.priceMin;
  if(typeof savedWorkspace.priceMax==="string")state.priceMax=savedWorkspace.priceMax;
  if(typeof savedWorkspace.location==="string")state.location=savedWorkspace.location;
  if(typeof savedWorkspace.mode==="string")state.mode=savedWorkspace.mode;
}
const HH_LISTING_DRAFT_KEY="hh_listing_draft_v1";
const HH_ACTIVE_CHAT_KEY="hh_active_chat_v1";
function persistWorkspace(){
  try{
    const params=new URLSearchParams(location.search);
    if(passwordRecoveryPending||params.has("listing")||params.has("shared")||params.has("public"))return;
    localStorage.setItem("hh_workspace_resume",JSON.stringify({
      view:state.view==="dashboard"?"dashboard":"marketplace",
      dashboardTab:state.dashboardTab||"overview",search:state.search||"",sort:state.sort||"featured",
      priceMin:state.priceMin||"",priceMax:state.priceMax||"",country:state.country||"",
      location:state.location||"All locations",category:state.category||"All categories",mode:state.mode||"All"
    }));
  }catch(error){console.warn("Workspace position could not be saved:",error?.message||error)}
}
function saveListingDraft(form){
  if(!form)return;
  const values={};
  [...form.elements].forEach(el=>{
    if(!el.name||el.type==="file"||el.type==="password"||el.disabled)return;
    if(el.type==="checkbox"||el.type==="radio")values[el.name]={checked:!!el.checked,value:el.value};
    else values[el.name]=el.value;
  });
  try{localStorage.setItem(HH_LISTING_DRAFT_KEY,JSON.stringify({userId:authUser?.id||null,values}))}catch(error){console.warn("Listing draft could not be saved:",error?.message||error)}
}
function restoreListingDraft(form){
  if(!form)return;
  try{
    const draft=JSON.parse(localStorage.getItem(HH_LISTING_DRAFT_KEY)||"null");
    if(!draft||draft.userId!==authUser?.id||!draft.values||typeof draft.values!=="object")return;
    const values=draft.values;
    [...form.elements].forEach(el=>{
      if(!el.name||el.type==="file"||el.type==="password"||!(el.name in values))return;
      const saved=values[el.name];
      if(el.type==="checkbox"||el.type==="radio"){
        if(saved&&typeof saved==="object")el.checked=!!saved.checked&&el.value===saved.value;
      }else if(!el.multiple)el.value=String(saved??"");
    });
  }catch(error){console.warn("Listing draft could not be restored:",error?.message||error)}
}
let chatTimer=null, chatOpenSequence=0, chatOpeningConversationId=null, chatOpeningPromise=null;
let marketplacePresenceChannel=null,marketplacePresenceUserId=null,marketplacePresenceRefresh=null;
const marketplaceOnlineSellers=new Set();
let activeHarvestCall=null, harvestCallChannel=null, harvestCallConversationId=null, activeChatConversationId=null, activeChatPeerId=null, harvestCallChannelReady=false;
let harvestCallToneTimer=null,harvestCallTonePulseTimer=null,harvestCallAudioContext=null;
const chatImageUrlCache=new Map();
const CHAT_IMAGE_MARKER=/^\[\[HH_CHAT_IMAGE:([^\]]+)\]\](?:\n([\s\S]*))?$/;
const CHAT_CALL_MARKER=/^\[\[HH_MISSED_CALL:([a-zA-Z0-9-]+):(audio|video)\]\]$/;
state.rewardAdmin=[];state.verificationRequests=[];state.sellerPerformance={listings:0,approved:0,pending:0,rejected:0,views:0,chats:0,uniqueBuyers:0,recommendations:0};state.listingPerformance=[];state.featuredListings=[];state.professionalSellers=[];state.advertisingRequests=[];state.advertisingCampaigns=[];state.advertisingReport=[];
const $=(s,r=document)=>r.querySelector(s), queryAll=(s,r=document)=>{const found=r.querySelectorAll(s);if(!found)return [];if(typeof found.forEach==="function")return Array.from(found);if(typeof found[Symbol.iterator]==="function")return Array.from(found);return [found]};
const json=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const users=()=>{let us=json(KEYS.users,[]);if(!us.some(u=>u.email===DEMO_ADMIN.email)){us.push({...DEMO_ADMIN});put(KEYS.users,us)}return us};
const session=()=>json(KEYS.session,null);
const user=()=> authUser ? ({...authUser,...(authProfile||{}), email:authUser.email, id:authUser.id, name:(authProfile&&authProfile.full_name)||authUser.user_metadata?.full_name||authUser.email, role:(authProfile&&authProfile.role)||authUser.user_metadata?.role||"Buyer"}) : (session()?users().find(u=>u.email===session().email):null);
const countryInfo=()=>C.SUPPORTED_COUNTRIES.find(x=>x.name===state.country)||C.SUPPORTED_COUNTRIES[0];
const listings=()=>json(KEYS.sellerListings,[]).filter(l=>l&&l.seller_id&&String(l.status||"").toLowerCase()==="approved");
async function resolveListing(listingId){
  const id=String(listingId||"").trim();
  if(!id)return null;
  const local=listings().find(x=>String(x.id)===id);
  if(local)return local;
  if(!sb)return null;
  try{
    const {data,error}=await sb.from("listings").select("*").eq("id",id).maybeSingle();
    if(error||!data)return null;
    if(String(data.status||"").toLowerCase()!=="approved")return null;
    let sellerName=data.seller_name||"HarvestHome Seller";
    try{
      if(data.seller_id){
        const p=await sb.from("profiles").select("full_name,verified").eq("id",data.seller_id).maybeSingle();
        if(!p.error&&p.data?.full_name)sellerName=p.data.full_name;
      }
    }catch{}
    return {...data,id:data.id,seller:sellerName,sellerVerified:false,professionalSeller:false,images:data.cover_url?[{data:data.cover_url}]:[],video:data.video_url?{data:data.video_url}:null,views:data.views||0};
  }catch(e){
    console.warn("Listing resolver failed:",e.message);
    return null;
  }
}
async function ensureSharedListing(){
  const params=new URLSearchParams(window.location.search);
  if(params.get("shared")!=="listing")return;
  const id=params.get("listing");
  if(!id){state.sharedListingChecked=true;return;}
  if(state.sharedListing&&String(state.sharedListing.id)===String(id)){state.sharedListingChecked=true;return;}
  const listing=await resolveListing(id);
  if(listing&&String(listing.status||"").toLowerCase()==="approved"){
    state.sharedListing=listing;
  }
  state.sharedListingChecked=true;
}
function isFreeListing(l){return String(l?.publication_plan||"free").toLowerCase()==="free"}
function listingPublicationExpiry(l){
  if(l?.publish_expires_at)return new Date(l.publish_expires_at);
  const plan=String(l?.publication_plan||"free").toLowerCase();
  if(plan.startsWith("featured")){
    const promotion=state.featuredListings.find(x=>String(x.listing_id)===String(l?.id));
    if(promotion?.ends_at)return new Date(promotion.ends_at);
  }
  return null;
}
function freeListingExpired(l){const expiry=listingPublicationExpiry(l);return !!expiry&&Number.isFinite(expiry.getTime())&&expiry.getTime()<=Date.now()}
function freeListingRemainingMs(l){if(!isFreeListing(l)||!l?.publish_expires_at)return null;return Math.max(0,new Date(l.publish_expires_at).getTime()-Date.now())}
function listingPublicationRemainingMs(l){const expiry=listingPublicationExpiry(l);return expiry&&Number.isFinite(expiry.getTime())?Math.max(0,expiry.getTime()-Date.now()):null}
function formatFreeCountdown(l){const ms=listingPublicationRemainingMs(l);if(ms===null)return "";if(ms<=0)return "Expired";const total=Math.floor(ms/1000),d=Math.floor(total/86400),h=Math.floor((total%86400)/3600),m=Math.floor((total%3600)/60),s=total%60;return (d?d+"d ":"")+h+"h "+String(m).padStart(2,"0")+"m "+String(s).padStart(2,"0")+"s remaining"}
async function syncProfessionalSellers(){
  state.professionalSellers=[];
  if(!sb)return;
  try{
    const {data,error}=await sb.from("professional_seller_subscriptions").select("user_id,payment_id,starts_at,ends_at,status").eq("status","active").gt("ends_at",new Date().toISOString());
    if(error)throw error;
    state.professionalSellers=data||[];
  }catch(e){console.warn("Professional Seller badge sync skipped:",e.message)}
}
function isProfessionalSeller(userId){return state.professionalSellers.some(x=>String(x.user_id)===String(userId)&&x.status==="active"&&new Date(x.ends_at)>new Date())}
async function syncListings(){
  if(!sb)return;
  try{
    // Keep the public marketplace read independent of profile relationships.
    // A profile/RLS/relationship issue must never hide approved listings.
    const primary=await sb.from("listings")
      .select("*")
      .order("created_at",{ascending:false});
    if(primary.error)throw primary.error;

    const rows=primary.data||[];
    const approvedRows=rows.filter(l=>{
      if(!l||!l.seller_id)return false;
      if(String(l.status||"").trim().toLowerCase()==="deleted")return false;
      if(String(l.status||"approved").trim().toLowerCase()!=="approved")return false;
      return true;
    });

    // Seller names and verification are optional enrichment only.
    let profilesById={};
    const sellerIds=[...new Set(approvedRows.map(l=>String(l.seller_id)).filter(Boolean))];
    let partnerBySellerId={};
    if(sellerIds.length){
      try{
        const partnerResult=await sb.from("partner_storefronts").select("seller_id,slug").eq("is_published",true).in("seller_id",sellerIds);
        if(!partnerResult.error)(partnerResult.data||[]).forEach(p=>{partnerBySellerId[String(p.seller_id)]=p.slug});
      }catch(partnerError){console.warn("Partner badge enrichment skipped:",partnerError.message)}
    }
    if(sellerIds.length){
      try{
        const profileResult=await sb.from("profiles")
          .select("id,full_name,verified")
          .in("id",sellerIds);
        if(!profileResult.error){
          (profileResult.data||[]).forEach(p=>{profilesById[String(p.id)]=p});
        }
      }catch(profileError){
        console.warn("Listing seller profile enrichment skipped:",profileError.message);
      }
    }

    const base=approvedRows.map(l=>{
      const p=profilesById[String(l.seller_id)];
      return {
        ...l,
        id:l.id,
        ownerEmail:authUser?.id===l.seller_id?(authUser.email||""):undefined,
        seller:p?.full_name||l.seller_name||"HarvestHome Seller",
        sellerVerified:!!p?.verified,
        professionalSeller:false,
        partnerStorefrontSlug:partnerBySellerId[String(l.seller_id)]||"",
        images:l.cover_url?[{data:getListingMediaPublicUrl(l.cover_url)}].filter(x=>x.data):[],
        video:l.video_url?{data:l.video_url}:null,
        views:l.views||0
      };
    });

    if(base.length){
      const mediaResult=await sb.from("listing_media")
        .select("listing_id,media_type,storage_path")
        .in("listing_id",base.map(l=>l.id));

      if(!mediaResult.error){
        const byListing={};
        (mediaResult.data||[]).forEach(m=>{
          if(!byListing[m.listing_id])byListing[m.listing_id]={images:[],video:null};
          const publicUrl=getListingMediaPublicUrl(m.storage_path);
          if(m.media_type==="image"){
            if(!byListing[m.listing_id].images.some(x=>x.data===publicUrl)){
              byListing[m.listing_id].images.push({data:publicUrl});
            }
          }else if(m.media_type==="video"){
            byListing[m.listing_id].video={data:publicUrl};
          }
        });
        base.forEach(l=>{
          const media=byListing[l.id];
          if(!media)return;
          const fallback=l.cover_url?[{data:getListingMediaPublicUrl(l.cover_url)}].filter(x=>x.data):[];
          l.images=media.images.length?media.images:fallback;
          const coverImageUrl=l.cover_url?getListingMediaPublicUrl(l.cover_url):"";
          if(coverImageUrl&&!l.images.some(x=>x.data===coverImageUrl))
            l.images=[{data:coverImageUrl},...l.images];
          if(media.video)l.video=media.video;
        });
      }else{
        console.warn("Listing media sync skipped:",mediaResult.error.message);
      }
    }

    base.forEach(l=>{l.professionalSeller=isProfessionalSeller(l.seller_id)});
    const cached=json(KEYS.sellerListings,[]);
    const remoteIds=new Set(base.map(x=>String(x.id)));
    // Also load the signed-in seller's own expired/pending/rejected rows so
    // My Listings remains useful even when browser cache is empty.
    let ownedRows=[];
    if(authUser){
      try{
        const ownResult=await sb.from("listings").select("*").eq("seller_id",authUser.id);
        if(ownResult.error)throw ownResult.error;
        ownedRows=(ownResult.data||[]).filter(x=>String(x.status||"").toLowerCase()!=="deleted");
      }catch(ownError){
        console.warn("Seller-owned listing sync skipped:",ownError.message);
      }
    }
    const ownedIds=new Set(ownedRows.map(x=>String(x.id)));
    const cacheById=new Map(base.map(x=>[String(x.id),x]));
    ownedRows.forEach(l=>{
      const id=String(l.id);
      if(!remoteIds.has(id)){
        cacheById.set(id,{
          ...l,
          seller:l.seller_name||authUser?.user_metadata?.full_name||authUser?.email||"HarvestHome Seller",
          sellerVerified:false,
          professionalSeller:false,
          images:l.cover_url?[{data:l.cover_url}]:[],
          video:l.video_url?{data:l.video_url}:null,
          views:l.views||0
        });
      }
    });
    const mineCached=cached.filter(
      x=>x&&String(x.seller_id)===String(authUser?.id)&&!remoteIds.has(String(x.id))&&!ownedIds.has(String(x.id))&&String(x.status||"").toLowerCase()!=="deleted"
    );
    mineCached.forEach(x=>cacheById.set(String(x.id),x));
    put(KEYS.sellerListings,[...cacheById.values()]);

    const sharedId=new URLSearchParams(window.location.search).get("listing");
    state.sharedListing=sharedId
      ?base.find(x=>String(x.id)===String(sharedId))||null
      :null;
    if(sharedId)state.sharedListingChecked=!!state.sharedListing;
  }catch(e){
    console.warn("Supabase listings sync failed",e.message);
    state.sharedListing=null;
    if(new URLSearchParams(window.location.search).get("shared")==="listing")state.sharedListingChecked=false;
  }
}
function rewardDefaults(){return {points:0,participation:0,recommendations:0,referralPoints:0,buyers:0}}
function localReward(email,field,points=0){
  if(!email)return;
  const all=json(KEYS.rewards,{});
  const r={...rewardDefaults(),...(all[email]||{})};
  r[field]=(Number(r[field])||0)+Number(points||0);
  r.points=(Number(r.participation)||0)+(Number(r.recommendations)||0)+(Number(r.referralPoints)||0);
  all[email]=r;put(KEYS.rewards,all);
}
function getReward(email){return {...rewardDefaults(),...(json(KEYS.rewards,{})[email]||{})}}
async function syncRewards(){
  if(!sb||!authUser)return;
  try{
    const {data,error}=await sb.from("seller_rewards").select("*").eq("user_id",authUser.id).maybeSingle();
    if(!error&&data){
      const all=json(KEYS.rewards,{});
      all[authUser.email]={points:data.points||0,participation:data.participation_points||0,recommendations:data.recommendation_points||0,referralPoints:data.buyer_referral_points||0,buyers:data.buyer_count||0,recommendationCount:data.recommendation_count||0};
      put(KEYS.rewards,all);
    }
  }catch(e){console.warn("Rewards sync failed",e.message)}
}
async function syncAdminRewards(){
  if(!sb||!authUser||!['Admin','Moderator'].includes(user()?.role)){state.rewardAdmin=[];state.listingModerationLogs=[];return}
  try{const {data,error}=await sb.rpc('get_reward_eligibility');if(error)throw error;state.rewardAdmin=data||[]}
  catch(e){console.warn('Admin reward eligibility sync failed',e.message);state.rewardAdmin=[]}
  try{const {data,error}=await sb.from('listing_moderation_logs').select('id,listing_id,seller_id,listing_title,actor_role,action,reason,previous_status,new_status,created_at').order('created_at',{ascending:false}).limit(50);if(error)throw error;state.listingModerationLogs=data||[]}
  catch(e){console.warn('Listing moderation history could not be loaded:',e.message);state.listingModerationLogs=[]}
}
async function syncVerificationRequests(){
  state.verificationRequests=[];
  if(!sb||!authUser||!['Admin','Moderator'].includes(user()?.role))return;
  try{
    // Keep the staff queue independent of the profiles table relationship.
    // This avoids a nested-profile RLS/relationship failure hiding paid requests.
    const {data,error}=await sb.from('seller_verification_requests').select('id,user_id,payment_id,status,submitted_at,reviewed_at,reviewer_note').order('submitted_at',{ascending:false});
    if(error)throw error;
    state.verificationRequests=(data||[]).map(r=>({...r,profiles:{full_name:r.user_id}}));
  }catch(e){
    console.warn('Seller verification sync failed',e.message);
    state.verificationRequests=[];
  }
}
async function reviewVerification(requestId,decision){
  if(!sb||!authUser||!['Admin','Moderator'].includes(user()?.role))return;
  // The dashboard buttons use "approve"/"reject"; the database function expects "approved"/"rejected".
  const normalizedDecision=decision==='approve'?'approved':decision==='reject'?'rejected':decision;
  if(!['approved','rejected'].includes(normalizedDecision)){toast('Invalid verification decision.',true);return}
  const row=state.verificationRequests.find(x=>String(x.id)===String(requestId));
  const sellerName=row?.profiles?.full_name||'Seller';
  const note=prompt((normalizedDecision==='approved'?'Approve':'Reject')+' Seller Verification for '+sellerName+'?\\n\\nOptional reviewer note:')||null;
  if(normalizedDecision==='rejected'&&note===null)return;
  try{
    const {data,error}=await sb.rpc('review_seller_verification',{p_request_id:requestId,p_decision:normalizedDecision,p_note:note});
    if(error)throw error;
    if(!data?.reviewed&&data?.status!=='approved'&&data?.status!=='rejected')throw new Error('Verification review could not be completed.');
    if(data.user_id){
      await createNotification(data.user_id,'verification','Seller verification '+(data.status==='approved'?'approved':'not approved'),
        data.status==='approved'?'Your Seller Verification has been approved. Your profile now shows a Verified Seller badge.':('Your Seller Verification request was not approved.'+(note?' Reviewer note: '+note:'')));
    }
    await syncVerificationRequests();await syncComplianceQueue();await syncListings();render();
    toast(data.status==='approved'?'Seller verified successfully.':'Seller verification rejected.');
  }catch(e){toast(e.message||'Seller verification review failed.',true)}
}
async function reportListing(id){
 if(!authUser){auth("login");toast("Please sign in to report a listing.",true);return}
 const reason=prompt("Why are you reporting this listing? Enter one: suspected_scam, fake_or_misleading, stolen_property, counterfeit_goods, prohibited_item, false_ownership_claim, impersonation, other");
 if(!reason)return;
 const allowed=["suspected_scam","fake_or_misleading","stolen_property","counterfeit_goods","prohibited_item","false_ownership_claim","impersonation","other"];
 const normalized=String(reason).trim().toLowerCase().replace(/[\s-]+/g,"_");
 if(!allowed.includes(normalized)){toast("Please enter one of the listed report reasons.",true);return}
 const details=prompt("Add any helpful details (optional, max 2,000 characters).")||"";
 try{
  const {data,error}=await sb.rpc("submit_listing_fraud_report",{p_listing_id:id,p_reason:normalized,p_details:details});
  if(error)throw error;
  if(!data?.success)throw new Error("Your report could not be submitted.");
  toast("Thank you. Your report has been sent privately to HarvestHome moderation.");
 }catch(e){toast(e.message||"Report could not be submitted.",true)}
}
async function syncComplianceQueue(){
 state.complianceDocuments=[];state.fraudReports=[];
 if(!sb||!authUser||!["Admin","Moderator"].includes(user()?.role))return;
 try{
  const docs=await sb.from("seller_listing_documents").select("id,listing_id,seller_id,document_type,registration_reference,storage_path,original_file_name,mime_type,file_size_bytes,review_status,is_current,created_at").eq("is_current",true).order("created_at",{ascending:false}).limit(100);
  if(docs.error)throw docs.error;
  const listingIds=[...new Set((docs.data||[]).map(x=>x.listing_id))],listingsById={};
  if(listingIds.length){const lr=await sb.from("listings").select("id,title,category,status,compliance_status").in("id",listingIds);if(!lr.error)(lr.data||[]).forEach(x=>listingsById[x.id]=x)}
  state.complianceDocuments=(docs.data||[]).map(x=>({...x,listing:listingsById[x.listing_id]||null}));
 }catch(e){console.warn("Compliance document queue could not load:",e.message)}
 try{
  const reports=await sb.from("listing_fraud_reports").select("id,listing_id,reporter_id,reason,details,status,staff_notes,created_at").in("status",["open","investigating"]).order("created_at",{ascending:false}).limit(100);
  if(reports.error)throw reports.error;
  const listingIds=[...new Set((reports.data||[]).map(x=>x.listing_id))],listingsById={};
  if(listingIds.length){const lr=await sb.from("listings").select("id,title,category,status").in("id",listingIds);if(!lr.error)(lr.data||[]).forEach(x=>listingsById[x.id]=x)}
  state.fraudReports=(reports.data||[]).map(x=>({...x,listing:listingsById[x.listing_id]||null}));
 }catch(e){console.warn("Listing fraud report queue could not load:",e.message)}
}
async function reviewComplianceDocument(id,action){
 if(!sb||!authUser||!["Admin","Moderator"].includes(user()?.role))return;
 let note="";
 if(action!=="approved"){note=prompt(action==="rejected"?"Why is this document rejected?":"What additional information is required?")||"";if(note.trim().length<5){toast("Please provide a clear review note of at least five characters.",true);return}}
 try{
  const {data,error}=await sb.rpc("review_seller_listing_document",{p_document_id:id,p_action:action,p_note:note||null});
  if(error)throw error;if(!data?.success)throw new Error("Document review was not completed.");
  await syncComplianceQueue();await syncListings();render();
  toast("Document review saved.");
 }catch(e){toast(e.message||"Document review failed.",true)}
}
async function openComplianceDocument(id){
 const row=state.complianceDocuments.find(x=>String(x.id)===String(id));if(!row)return;
 try{
  const {data,error}=await sb.storage.from("seller-documents").createSignedUrl(row.storage_path,90);
  if(error)throw error;if(!data?.signedUrl)throw new Error("Secure preview link unavailable.");
  window.open(data.signedUrl,"_blank","noopener,noreferrer");
 }catch(e){toast(e.message||"Document could not be opened.",true)}
}
async function reviewFraudReport(id,status){
 if(!sb||!authUser||!["Admin","Moderator"].includes(user()?.role))return;
 const note=prompt("Add a private moderation note (optional):")||"";
 try{
  const {data,error}=await sb.rpc("review_listing_fraud_report",{p_report_id:id,p_status:status,p_staff_note:note||null});
  if(error)throw error;if(!data?.success)throw new Error("Fraud report review was not saved.");
  await syncComplianceQueue();render();toast("Fraud report updated.");
 }catch(e){toast(e.message||"Report update failed.",true)}
}
async function syncSellerPerformance(){
  state.sellerPerformance={listings:0,approved:0,pending:0,rejected:0,views:0,chats:0,uniqueBuyers:0,recommendations:0};
  if(!authUser||!sb)return;
  try{
    const {data,error}=await sb.from('listings').select('id,status,views').eq('seller_id',authUser.id);
    if(error)throw error;
    const rows=data||[],perf=state.sellerPerformance;
    perf.listings=rows.length;
    perf.approved=rows.filter(x=>x.status==='approved').length;
    perf.pending=rows.filter(x=>x.status==='pending').length;
    perf.rejected=rows.filter(x=>x.status==='rejected').length;
    perf.views=rows.reduce((sum,x)=>sum+(Number(x.views)||0),0);
    const {count,error:chatError}=await sb.from('conversations').select('id',{count:'exact',head:true}).eq('seller_id',authUser.id);
    if(!chatError)perf.chats=count||0;
    const r=getReward(authUser.email);
    perf.uniqueBuyers=Number(r.buyers)||0;
    perf.recommendations=Number(r.recommendationCount)||0;
  }catch(e){console.warn('Seller performance sync failed',e.message)}
}
const isFeatured=id=>state.featuredListings.some(x=>String(x.listing_id)===String(id)&&new Date(x.starts_at)<=new Date()&&new Date(x.ends_at)>new Date());

async function syncFeatured(){
  state.featuredListings=[];
  if(!sb)return;
  try{
    // Keep expired promotion dates available so the listing's paid publication
    // period can end correctly even after its Featured highlight expires.
    const {data,error}=await sb.from("featured_listings").select("listing_id,starts_at,ends_at");
    if(error)throw error;
    state.featuredListings=data||[];
  }catch(e){console.warn("Featured listings sync failed",e.message)}
}

async function featureListing(id){
  const u=user();
  if(!u||!authUser){auth("login");toast("Log in to manage featured listings.",true);return}
  if(!["Admin","Moderator"].includes(u.role)){toast("Only an Admin or Moderator can manage featured listings.",true);return}
  if(!isFeatured(id)){
    toast("Paid Featured promotions can only be activated after successful Paystack payment.",true);
    return;
  }
  try{
    const {error}=await sb.rpc("set_listing_featured",{p_listing_id:id,p_days:0});
    if(error)throw error;
    await syncFeatured();
    render();
    toast("Featured promotion removed.");
  }catch(e){toast(e.message||"Featured listing could not be updated.",true)}
}

async function syncListingPerformance(){
  state.listingPerformance=[];
  if(!sb||!authUser)return;
  try{
    const {data,error}=await sb.rpc('get_seller_listing_performance',{p_seller_id:authUser.id});
    if(error)throw error;
    state.listingPerformance=data||[];
  }catch(e){console.warn('Listing performance sync failed',e.message)}
}
async function recordListingView(listingId){
  if(!sb||!authUser||!listingId)return;
  const key='hh_v10_listing_views';
  const seen=json(key,{});
  const now=Date.now(),last=Number(seen[String(listingId)]||0);
  if(now-last<30*60*1000)return;
  seen[String(listingId)]=now;put(key,seen);
  try{await sb.rpc('record_listing_view',{p_listing_id:listingId});await syncListingPerformance()}catch(e){console.warn('Listing view could not be recorded:',e.message)}
}
async function awardParticipation(points,reason){
  const u=user();if(!u)return;
  if(sb&&authUser){
    const {error}=await sb.rpc("award_participation_points",{p_user_id:authUser.id,p_points:Number(points),p_reason:reason||"participation"});
    if(!error){localReward(u.email,"participation",points);await syncRewards();return}
  }
  localReward(u.email,"participation",points);
}
async function awardListingParticipation(listingId){
  if(!sb||!authUser||!listingId)return;
  try{
    // Server-side reward logic validates ownership, excludes free listings,
    // and awards points only once per listing.
    const {error}=await sb.rpc("award_listing_creation_reward",{p_listing_id:listingId});
    if(error)throw error;
    await syncRewards();
  }catch(e){console.warn("Listing participation reward could not be recorded:",e.message)}
}
async function recommendSeller(listingId){
  const u=user();
  if(!u){auth("login");toast("Log in to recommend a seller.",true);return}
  const l=listings().find(x=>String(x.id)===String(listingId));
  if(!l||!l.seller_id){toast("This listing is not connected to a seller account yet.",true);return}
  if(l.seller_id===u.id){toast("You cannot recommend yourself.",true);return}
  try{
    if(sb&&authUser){
      const {error}=await sb.rpc("recommend_seller",{p_seller_id:l.seller_id,p_listing_id:l.id});
      if(error)throw error;
      await syncListingPerformance();
    }else{
      const all=json(KEYS.recommendations,[]);
      const key=`${u.email}:${l.seller_id}:${l.id}`;
      if(all.some(x=>x.key===key)){toast("You already recommended this seller.",true);return}
      all.push({key,buyerEmail:u.email,seller_id:l.seller_id,listing_id:l.id,date:new Date().toISOString()});
      put(KEYS.recommendations,all);
    }
    try{await createNotification(l.seller_id,'reward','Seller recommendation received','A buyer recommended your seller profile through your approved listing. You earned recommendation points.',l.id)}catch(e){console.warn('Reward notification could not be created:',e.message)}
    toast("Seller recommended. Thank you!");
  }catch(err){toast(err.message||"Recommendation could not be saved.",true)}
}

async function openSellerReviews(sellerId,sellerName="HarvestHome Seller"){
  if(!sb||!sellerId){toast("Seller reviews are temporarily unavailable.",true);return}
  const root=$("#modalRoot");if(!root)return;
  root.innerHTML='<div class="modal-backdrop"><div class="modal wide"><p>Loading seller reviews…</p></div></div>';
  try{
    const [reviewResult,summaryResult]=await Promise.all([
      sb.rpc("get_seller_reviews",{p_seller_id:sellerId}),
      sb.rpc("get_seller_review_summary",{p_seller_id:sellerId})
    ]);
    if(reviewResult.error)throw reviewResult.error;
    if(summaryResult.error)throw summaryResult.error;
    const summary=summaryResult.data||{};
    let context=null;
    if(authUser){
      const c=await sb.rpc("get_seller_review_context",{p_seller_id:sellerId});
      if(c.error)throw c.error;
      context=c.data||null;
    }
    const reviews=reviewResult.data||[];
    const average=Number(summary.average_rating||0),totalReviews=Number(summary.review_count||0);
    const canReply=!!authUser&&String(authUser.id)===String(sellerId);
    const reviewCards=reviews.map(r=>{
      const own=!!authUser&&r.is_own===true;
      return `<article class="hh-review-card">
        <div class="hh-review-top"><div><b>${esc(r.reviewer_name||"HarvestHome buyer")}</b><small>${new Date(r.created_at).toLocaleDateString()}</small></div><strong aria-label="${Number(r.rating)} out of 5 stars">${"★".repeat(Number(r.rating)||0)}<span>${"☆".repeat(5-(Number(r.rating)||0))}</span></strong></div>
        <p>${esc(r.comment)}</p>
        ${r.seller_reply?`<div class="hh-seller-reply"><b>Seller response</b><p>${esc(r.seller_reply)}</p></div>`:""}
        ${canReply?`<form class="hh-review-reply-form" data-review-reply-form data-review-id="${esc(r.id)}"><label>Reply to this review<textarea name="reply" maxlength="1000" rows="2" required placeholder="Thank the buyer or respond professionally…">${esc(r.seller_reply||"")}</textarea></label><button class="outline-btn" type="submit">Save reply</button></form>`:""}
        ${authUser&&!own&&!canReply?`<button type="button" class="hh-report-review" data-review-report="${esc(r.id)}">Report review</button>`:""}
      </article>`;
    }).join("");
    const reviewForm=context?.eligible?`<form id="sellerReviewForm" class="hh-review-form">
      <h3>${context.has_review?"Update your review":"Share your experience"}</h3>
      <p>Only buyers who have started a HarvestHome chat with this seller can leave a review. Your submission is checked by our moderation team before it appears publicly.</p>
      <label>Rating<select name="rating" required><option value="">Choose a rating</option>${[5,4,3,2,1].map(n=>`<option value="${n}" ${Number(context.rating)===n?"selected":""}>${n} star${n===1?"":"s"}</option>`).join("")}</select></label>
      <label>Your review<textarea name="comment" minlength="10" maxlength="1000" rows="4" required placeholder="Describe your communication and experience with this seller…">${esc(context.comment||"")}</textarea></label>
      <button class="primary-btn" type="submit">${context.has_review?"Submit updated review":"Submit review"}</button>
      ${context.has_review&&context.status==="pending"?'<small>Your latest review is awaiting moderation.</small>':""}
    </form>`:(authUser?'<div class="hh-review-note">To help keep reviews credible, you can review this seller after starting a private chat with them on HarvestHome. One review is allowed per buyer per seller.</div>':'<div class="hh-review-note">Sign in and start a HarvestHome chat with this seller before leaving a review.</div>');
    root.innerHTML=`<div class="modal-backdrop" data-review-backdrop><section class="modal wide hh-reviews-modal" role="dialog" aria-modal="true" aria-labelledby="hhReviewsTitle">
      <button type="button" class="modal-close" data-review-close aria-label="Close">×</button>
      <span class="eyebrow">HarvestHome seller reputation</span><h2 id="hhReviewsTitle">${esc(sellerName)} · Reviews</h2>
      <div class="hh-review-summary"><strong>${average?average.toFixed(1):"—"}</strong><span><b>${average?"★".repeat(Math.round(average)):"No ratings yet"}</b><small>${totalReviews} published review${totalReviews===1?"":"s"}</small></span></div>
      ${reviewForm}
      <div class="hh-review-list"><h3>Buyer feedback</h3>${reviewCards||'<div class="empty-state compact"><div>⭐</div><h3>No published reviews yet</h3><p>Verified chat participants can be the first to share their experience.</p></div>'}</div>
      <small class="demo-note">Reviews reflect individual experiences and are not a guarantee of a seller, listing, product, or transaction. Always carry out your own checks.</small>
    </section></div>`;
    bindSellerReviewModal(sellerId,sellerName);
  }catch(error){
    root.innerHTML=`<div class="modal-backdrop"><section class="modal"><button class="modal-close" data-review-close>×</button><h2>Reviews unavailable</h2><p>${esc(error.message||"Please try again later.")}</p></section></div>`;
    queryAll("[data-review-close]",root).forEach(b=>b.onclick=()=>root.innerHTML="");
  }
}
function bindSellerReviewModal(sellerId,sellerName){
  const root=$("#modalRoot");
  queryAll("[data-review-close]",root).forEach(b=>b.onclick=()=>root.innerHTML="");
  root?.querySelector("[data-review-backdrop]")?.addEventListener("click",e=>{if(e.target===e.currentTarget)root.innerHTML=""});
  $("#sellerReviewForm")?.addEventListener("submit",async e=>{
    e.preventDefault();const form=e.currentTarget,fd=new FormData(form);
    const button=form.querySelector('button[type="submit"]');if(button){button.disabled=true;button.textContent="Submitting…"}
    try{
      const {error}=await sb.rpc("submit_seller_review",{p_seller_id:sellerId,p_rating:Number(fd.get("rating")),p_comment:String(fd.get("comment")||"").trim()});
      if(error)throw error;
      toast("Thank you. Your review has been sent for moderation.");
      await openSellerReviews(sellerId,sellerName);
    }catch(error){toast(error.message||"Your review could not be submitted.",true);if(button){button.disabled=false;button.textContent="Submit review"}}
  });
  queryAll("[data-review-reply-form]",root).forEach(form=>form.addEventListener("submit",async e=>{
    e.preventDefault();const fd=new FormData(form),button=form.querySelector('button[type="submit"]');
    if(button){button.disabled=true;button.textContent="Saving…"}
    try{
      const {error}=await sb.rpc("reply_to_seller_review",{p_review_id:form.dataset.reviewId,p_reply:String(fd.get("reply")||"").trim()});
      if(error)throw error;toast("Your response has been saved.");await openSellerReviews(sellerId,sellerName);
    }catch(error){toast(error.message||"Your response could not be saved.",true);if(button){button.disabled=false;button.textContent="Save reply"}}
  }));
  queryAll("[data-review-report]",root).forEach(button=>button.onclick=async()=>{
    const reason=prompt("Why are you reporting this review? Please provide a clear reason.");
    if(reason===null)return;
    try{
      const {error}=await sb.rpc("report_seller_review",{p_review_id:button.dataset.reviewReport,p_reason:reason.trim()});
      if(error)throw error;toast("Thank you. The report has been sent to HarvestHome moderation.");
      button.disabled=true;button.textContent="Report submitted";
    }catch(error){toast(error.message||"The report could not be submitted.",true)}
  });
}
async function loadSellerReviewModerationQueue(){
  const root=$("#sellerReviewQueue");if(!root||!sb)return;
  root.innerHTML='<p class="demo-note">Loading review submissions and reports…</p>';
  try{
    const {data,error}=await sb.rpc("get_seller_review_moderation_queue");if(error)throw error;
    const rows=data||[];
    root.innerHTML=rows.length?'<div class="table-wrap"><table><thead><tr><th>Seller</th><th>Buyer</th><th>Rating & review</th><th>Reports</th><th>Action</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.seller_name||"HarvestHome Seller")+'<small>'+esc(String(r.seller_id).slice(0,8))+'</small></td><td>'+esc(r.reviewer_name)+'</td><td><b>'+Number(r.rating)+'/5 stars</b><small>'+esc(r.comment)+'</small><span class="status-pill '+(r.status==="pending"?"pending":"approved")+'">'+esc(r.status)+'</span></td><td>'+Number(r.report_count||0)+'<small>'+esc(r.report_reasons||"No open reports")+'</small></td><td><button class="outline-btn" data-review-moderate="published:'+esc(r.id)+'">Publish</button> <button class="danger-text" data-review-moderate="hidden:'+esc(r.id)+'">Hide</button></td></tr>').join("")+'</tbody></table></div>':'<div class="empty-state compact"><div>⭐</div><h3>No reviews need attention</h3><p>New reviews and reported feedback will appear here.</p></div>';
    queryAll("[data-review-moderate]",root).forEach(button=>button.onclick=async()=>{
      const [decision,id]=button.dataset.reviewModerate.split(":");
      if(!confirm(decision==="published"?"Publish this seller review?":"Hide this seller review from public view?"))return;
      button.disabled=true;
      try{
        const {error}=await sb.rpc("moderate_seller_review",{p_review_id:id,p_decision:decision});if(error)throw error;
        toast(decision==="published"?"Review published.":"Review hidden.");await loadSellerReviewModerationQueue();
      }catch(error){toast(error.message||"Moderation action failed.",true);button.disabled=false}
    });
  }catch(error){root.innerHTML='<div class="empty-state compact"><div>⚠️</div><h3>Review queue unavailable</h3><p>'+esc(error.message||"Please try again.")+'</p></div>'}
}

async function fav(id){
  const u=user();
  if(!u||!authUser){auth("login");toast("Log in to save a favourite.",true);return}
  if(!sb){toast("Favourites are unavailable right now.",true);return}
  try{
    const f=json(KEYS.favourites,{});
    const current=f[u.email]||[];
    if(current.includes(id)){
      const {error}=await sb.from('favourites').delete().eq('user_id',authUser.id).eq('listing_id',id);
      if(error)throw error;
      f[u.email]=current.filter(x=>x!==id);
      toast("Removed from favourites.");
    }else{
      const {error}=await sb.from('favourites').insert({user_id:authUser.id,listing_id:id});
      if(error)throw error;
      f[u.email]=[...current,id];
      toast("Saved to favourites.");
    }
    put(KEYS.favourites,f);
    render();
  }catch(e){toast(e.message||"Favourite could not be saved.",true)}
}

function esc(v=""){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]))}
let hhHomepageNewsCache=null,hhHomepageNewsPromise=null;
async function loadHomepageNews(){
 const grid=$("#homepage-news-grid"),status=$("#homepage-news-status");
 if(!grid||!status)return;
 if(hhHomepageNewsCache){renderHomepageNews(hhHomepageNewsCache);return}
 if(hhHomepageNewsPromise){await hhHomepageNewsPromise;return}
 const cfg=window.HARVESTHOME_CONFIG||{};
 if(!cfg.SUPABASE_URL||!cfg.SUPABASE_ANON_KEY){status.textContent="News is temporarily unavailable. Visit News & Insights for published stories.";return}
 hhHomepageNewsPromise=(async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
   const endpoint=new URL("/rest/v1/news_articles",cfg.SUPABASE_URL);
   endpoint.search=new URLSearchParams({select:"title,slug,category,excerpt,featured_image_url,published_at,created_at",status:"eq.published",order:"published_at.desc",limit:"8"}).toString();
   const response=await fetch(endpoint,{headers:{apikey:cfg.SUPABASE_ANON_KEY,Authorization:"Bearer "+cfg.SUPABASE_ANON_KEY,Accept:"application/json"},signal:controller.signal});
   if(!response.ok)throw new Error("News service returned HTTP "+response.status);
   const data=await response.json();
   hhHomepageNewsCache=Array.isArray(data)?data:[];
   renderHomepageNews(hhHomepageNewsCache);
  }catch(error){
   console.warn("Homepage news could not be loaded:",error.message);
   status.textContent=error.name==="AbortError"?"The newsroom is taking too long to respond. Please refresh or visit News & Insights.":"The latest stories could not be loaded right now. Please visit News & Insights.";
  }finally{clearTimeout(timer);hhHomepageNewsPromise=null}
 })();
 await hhHomepageNewsPromise;
}
function renderHomepageNews(stories){
 const grid=$("#homepage-news-grid"),status=$("#homepage-news-status");
 if(!grid||!status)return;
 if(!stories.length){status.textContent="No published headlines are available yet. Visit News & Insights for our newsroom and editorial resources.";grid.innerHTML="";return}
 status.textContent="Recently published stories from the HarvestHome newsroom.";
 grid.innerHTML=stories.map(a=>{
  const image=String(a.featured_image_url||"").startsWith("https://")?'<div class="hh-news-card-image"><img src="'+esc(a.featured_image_url)+'" alt="" loading="lazy"></div>':"";
  const date=a.published_at||a.created_at;
  const dateLabel=date&&!Number.isNaN(new Date(date).getTime())?new Date(date).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"}):"";
  return '<article class="hh-news-card">'+image+'<div class="hh-news-card-body"><span class="hh-news-category">'+esc(a.category||"News")+'</span><h3><a href="/news-story/'+encodeURIComponent(a.slug||"")+'">'+esc(a.title)+'</a></h3><p>'+esc(a.excerpt||"Read this story from the HarvestHome newsroom.")+'</p><div class="hh-news-card-meta"><small>'+esc(dateLabel)+'</small><a href="/news-story/'+encodeURIComponent(a.slug||"")+'">Read story <span aria-hidden="true">→</span></a></div></div></article>';
 }).join("");
}
function money(n,cur){try{return new Intl.NumberFormat("en",{style:"currency",currency:cur,maximumFractionDigits:0}).format(Number(n))}catch{return `${cur} ${n}`}}
function slug(v){return String(v).toLowerCase().replace(/\s+/g,"-")}
function toast(m,error=false){let t=$("#toast");if(!t){t=document.createElement("div");t.id="toast";document.body.append(t)}t.textContent=m;t.className="toast "+(error?"error ":"");requestAnimationFrame(()=>t.classList.add("show"));setTimeout(()=>t.classList.remove("show"),2800)}
function normalizeCategory(v){const x=String(v||"").trim();if(/^products?$/i.test(x))return "Products";return x}function displayCategory(v){return String(v)}
function options(a,s){return a.map(x=>`<option value="${esc(x)}" ${x===s?"selected":""}>${esc(displayCategory(x))}</option>`).join("")}
function listingCategoryChoices(){const configured=Array.isArray(C.CATEGORIES)?C.CATEGORIES.slice(1):[];return [...new Set(["Products",...configured.map(normalizeCategory)])].filter(x=>x&&x!=="All categories")}

function passwordResetPage(){
  return `<main style="min-height:100vh;background:#f5f7f2;padding:24px 16px;display:flex;align-items:center;justify-content:center">
    <section class="modal" style="width:min(100%,520px);margin:0">
      <span class="eyebrow">🌿 HarvestHome account recovery</span>
      <h2>Create a new password</h2>
      <p>Your password-reset link is valid. Set your new HarvestHome password below.</p>
      <form id="resetForm">
        <label>New password<div style="position:relative"><input id="resetPassword" name="password" type="password" minlength="8" required autocomplete="new-password" style="padding-right:46px"><button type="button" class="password-toggle" data-toggle-password="resetPassword" aria-label="Show password" title="Show password" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);z-index:5;border:0;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:4px;touch-action:manipulation">👁️</button></div></label>
        <label>Confirm password<div style="position:relative"><input id="resetConfirmPassword" name="confirm" type="password" minlength="8" required autocomplete="new-password" style="padding-right:46px"><button type="button" class="password-toggle" data-toggle-password="resetConfirmPassword" aria-label="Show password" title="Show password" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);z-index:5;border:0;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:4px;touch-action:manipulation">👁️</button></div></label>
        <button class="primary-btn full" type="submit">Update password</button>
      </form>
      <small class="demo-note">For your security, this page stays open until the new password is successfully saved.</small>
    </section>
  </main>`
}
function render(){
  persistWorkspace();
  const recovery=passwordRecoveryPending;
  // Preserve the homepage guide across app redraws and place it directly after listings.
  const staticGuide=document.querySelector(".hh-guide")||window.__hhStaticGuide||null;
  if(staticGuide)window.__hhStaticGuide=staticGuide;
  document.body.innerHTML=recovery
    ?passwordResetPage()
    :`<div id="app">${(()=>{const p=new URLSearchParams(window.location.search);const id=p.get("listing");return p.get("shared")==="listing"&&id?sharedListingPage(id):state.view==="marketplace"?marketplace():dashboard()})()}</div><div id="modalRoot"></div><div id="toast"></div><button type="button" id="homiLauncher" class="homi-launcher" aria-label="Open Homi HarvestHome Assistant" aria-expanded="false"><img src="/favicon.svg?v=3" alt="" class="homi-logo"><span>Ask Homi</span></button><section id="homiPanel" class="homi-panel" aria-label="Homi HarvestHome Assistant" hidden><header class="homi-header"><img src="/favicon.svg?v=3" alt="HarvestHome logo" class="homi-header-logo"><div><b>Homi</b><small>Your HarvestHome Assistant</small></div><button type="button" id="homiClose" aria-label="Close assistant">×</button></header><div id="homiMessages" class="homi-messages" aria-live="polite"><div class="homi-bubble homi-bot">Hello! I’m Homi, your HarvestHome Assistant. 🧡💚 Ask me about buying, renting, land, farm produce, products, selling, featured listings, payments, account help, or staying safe. I’ll guide you step by step.</div></div><div class="homi-quick"><button type="button" data-homi-quick="Find a house to rent">🏡 Rent a house</button><button type="button" data-homi-quick="How do I verify land documents?">📄 Land checks</button><button type="button" data-homi-quick="How do I publish a listing?">🛍️ Sell here</button><button type="button" data-homi-quick="What are the featured listing prices?">⭐ Featured prices</button><button type="button" data-homi-quick="How do I contact a seller?">💬 Contact seller</button><button type="button" data-homi-quick="Safety tips for buyers">🛡️ Safety</button></div><form id="homiForm" class="homi-form"><input id="homiInput" maxlength="600" autocomplete="off" placeholder="Ask Homi anything about HarvestHome…" aria-label="Ask Homi a question" required><button type="submit" aria-label="Send message">Send</button></form><small class="homi-disclaimer">Homi provides guided HarvestHome help. Confirm important property, payment, and legal details independently. Never share passwords or PINs.</small></section>`;
  applyAppearance();
  // Add accessible show/hide controls to each moderator section without changing its actions or data.
  if(!recovery){
    const adminContent=document.querySelector(".dashboard-content");
    if(adminContent && adminContent.querySelector(".panel-heading h2")?.textContent.includes("Moderation & Payments")){
      const headings=Array.from(adminContent.querySelectorAll(".panel-heading"));
      headings.forEach((heading,index)=>{
        if(index===0 || heading.dataset.hhCollapsible==="true")return;
        const sectionId="hh-moderator-section-"+index;
        const body=document.createElement("div");
        body.className="hh-moderator-section-body";
        body.id=sectionId;
        let next=heading.nextSibling;
        while(next && !(next.nodeType===1 && next.classList.contains("panel-heading"))){
          const current=next;
          next=next.nextSibling;
          body.appendChild(current);
        }
        heading.dataset.hhCollapsible="true";
        heading.classList.add("hh-moderator-section-heading");
        const toggle=document.createElement("button");
        toggle.type="button";
        toggle.className="hh-section-toggle";
        toggle.setAttribute("aria-controls",sectionId);
        toggle.setAttribute("aria-expanded","false");
        body.hidden=true;
        toggle.innerHTML='<span class="hh-section-toggle-label">View</span><span class="hh-section-chevron" aria-hidden="true">›</span>';
        toggle.addEventListener("click",(event)=>{
          event.preventDefault();
          event.stopPropagation();
          const open=toggle.getAttribute("aria-expanded")==="true";
          toggle.setAttribute("aria-expanded",String(!open));
          body.hidden=open;
          toggle.querySelector(".hh-section-toggle-label").textContent=open?"View":"Hide";
          toggle.querySelector(".hh-section-chevron").textContent=open?"›":"⌄";
        });
        heading.appendChild(toggle);
        heading.insertAdjacentElement("afterend",body);
      });
    }
  }
  if(!recovery && state.view==="marketplace" && window.__hhStaticGuide){
    const guideSlot=document.getElementById("hh-guide-slot");
    if(guideSlot)guideSlot.appendChild(window.__hhStaticGuide);
  }
  bind();
}
async function createNotification(userId,type,title,message,listingId=null){if(!userId)return false;const item={id:'local-'+Date.now()+'-'+Math.random().toString(36).slice(2),user_id:userId,type,title,message,listing_id:listingId,is_read:false,created_at:new Date().toISOString()};const n=json(KEYS.notifications,{});n[userId]=[item,...(n[userId]||[])];put(KEYS.notifications,n);if(sb){try{const {data,error}=await sb.from('notifications').insert({user_id:userId,type,title,message,listing_id:listingId}).select().single();if(error)throw error;const latest=json(KEYS.notifications,{});latest[userId]=[data,...(latest[userId]||[]).filter(x=>x.id!==item.id)];put(KEYS.notifications,latest);return true}catch(e){console.warn('Supabase notification could not be created:',e.message)}}return false}
async function syncNotifications(){if(!sb||!authUser)return;try{const {data,error}=await sb.from('notifications').select('*').eq('user_id',authUser.id).order('created_at',{ascending:false});if(error)throw error;const n=json(KEYS.notifications,{});const local=(n[authUser.id]||[]).filter(x=>String(x.id||'').startsWith('local-'));const remote=data||[];n[authUser.id]=[...local.filter(x=>!remote.some(r=>r.listing_id===x.listing_id&&r.type===x.type&&r.title===x.title)),...remote];put(KEYS.notifications,n)}catch(e){console.warn('Supabase notifications sync failed',e.message)}}
async function uploadProfilePhoto(file){if(!sb||!authUser){toast('Please log in first.',true);return}if(!file)return;if(!file.type.startsWith('image/')){toast('Please choose an image file.',true);return}if(file.size>5*1024*1024){toast('Profile photo must be 5 MB or smaller.',true);return}try{const uploadFile=await optimizeListingImage(file);const ext=(uploadFile.name.split('.').pop()||'jpg').replace(/[^a-zA-Z0-9]/g,'').toLowerCase()||'jpg';const path=authUser.id+'/avatar.'+ext;const up=await sb.storage.from('profile-media').upload(path,uploadFile,{upsert:true,contentType:uploadFile.type,cacheControl:'31536000'});if(up.error)throw up.error;const url=sb.storage.from('profile-media').getPublicUrl(path).data.publicUrl+'?v='+Date.now();const {error}=await sb.from('profiles').update({avatar_url:url,updated_at:new Date().toISOString()}).eq('id',authUser.id);if(error)throw error;await loadProfile();render();toast('Profile photo updated.')}catch(e){toast(e.message||'Profile photo could not be uploaded.',true)}}
async function markNotificationRead(id){
  if(!authUser)return;
  try{
    if(String(id).startsWith("listing-status:")){
      const r=json(KEYS.notificationReads,{}); r[authUser.id]=r[authUser.id]||{}; r[authUser.id][id]=true; put(KEYS.notificationReads,r); render(); return;
    }
    if(!sb)throw new Error("Notification service is unavailable.");
    const {error}=await sb.from("notifications").update({is_read:true}).eq("id",id).eq("user_id",authUser.id);
    if(error)throw error; await syncNotifications(); render();
  }catch(e){toast(e.message||"Notification could not be updated.",true)}
}
async function markAllNotificationsRead(){
  if(!authUser)return;
  try{
    const r=json(KEYS.notificationReads,{}); r[authUser.id]=r[authUser.id]||{};
    const mine=json(KEYS.sellerListings,[]).filter(x=>String(x.seller_id)===String(authUser.id));
    notificationFeed(mine).filter(n=>String(n.id).startsWith("listing-status:")).forEach(n=>{r[authUser.id][n.id]=true});
    put(KEYS.notificationReads,r);
    if(sb){const {error}=await sb.from("notifications").update({is_read:true}).eq("user_id",authUser.id).eq("is_read",false);if(error)throw error;await syncNotifications()}
    render(); toast("All notifications marked as read.")
  }catch(e){toast(e.message||"Notifications could not be updated.",true)}
}
async function deleteNotification(id){
  if(!authUser||!id)return;
  if(!window.confirm("Delete this notification?"))return;
  try{
    const key=String(id);
    if(key.startsWith("listing-status:")){
      const all=json(KEYS.notificationDismissals,{});all[authUser.id]=[...new Set([...(all[authUser.id]||[]),key])];put(KEYS.notificationDismissals,all);
    }else if(key.startsWith("local-")){
      const all=json(KEYS.notifications,{});all[authUser.id]=(all[authUser.id]||[]).filter(n=>String(n.id)!==key);put(KEYS.notifications,all);
    }else{
      if(!sb)throw new Error("Notification service is unavailable.");
      const {data,error}=await sb.from("notifications").delete().eq("id",key).eq("user_id",authUser.id).select("id");
      if(error)throw error;
      if(!data||!data.length)throw new Error("This notification could not be found under your account.");
      const all=json(KEYS.notifications,{});all[authUser.id]=(all[authUser.id]||[]).filter(n=>String(n.id)!==key);put(KEYS.notifications,all);
    }
    await syncNotifications();render();toast("Notification deleted.");
  }catch(e){toast(e.message||"Notification could not be deleted.",true)}
}
async function clearAllNotifications(){
  if(!authUser)return;
  const mine=notificationFeed(json(KEYS.sellerListings,[]).filter(x=>String(x.seller_id)===String(authUser.id)));
  if(!mine.length){toast("There are no notifications to clear.");return}
  if(!window.confirm("Clear all your notifications? This cannot be undone."))return;
  try{
    if(sb){
      const {error}=await sb.from("notifications").delete().eq("user_id",authUser.id);
      if(error)throw error;
    }
    const dismissals=json(KEYS.notificationDismissals,{});dismissals[authUser.id]=[...new Set([...(dismissals[authUser.id]||[]),...mine.filter(n=>n.synthetic).map(n=>String(n.id))])];put(KEYS.notificationDismissals,dismissals);
    const all=json(KEYS.notifications,{});all[authUser.id]=[];put(KEYS.notifications,all);
    await syncNotifications();render();toast("All notifications cleared.");
  }catch(e){toast(e.message||"Notifications could not be cleared.",true)}
}
async function syncFavourites(){
  if(!sb||!authUser)return;
  try{
    const {data,error}=await sb.from('favourites').select('listing_id').eq('user_id',authUser.id);
    if(error)throw error;
    const f=json(KEYS.favourites,{});
    f[authUser.email]=(data||[]).map(x=>x.listing_id);
    put(KEYS.favourites,f);
  }catch(e){console.warn('Supabase favourites sync failed',e.message)}
}
async function loadProfile(){if(!sb||!authUser){authProfile=null;return}const {data}=await sb.from('profiles').select('*').eq('id',authUser.id).maybeSingle();authProfile=data||null}
async function syncNewsroomAccess(){
  const wasActive=!!state.newsroomAccess;
  if(!authUser||!sb){state.newsroomAccess=false;return wasActive!==false;}
  try{
    const {data,error}=await sb.from("news_staff").select("active").eq("user_id",authUser.id).eq("active",true).maybeSingle();
    if(error)throw error;
    state.newsroomAccess=!!data?.active;
  }catch(error){
    console.warn("Newsroom access check failed; newsroom links are hidden until access can be verified:",error?.message||error);
    state.newsroomAccess=false;
  }
  return wasActive!==!!state.newsroomAccess;
}
async function syncPartnerStorefrontAccess(){
  const wasActive=!!state.partnerStorefrontAccess;
  if(!authUser||!sb){state.partnerStorefrontAccess=false;return wasActive;}
  try{
    const {data:{session}}=await sb.auth.getSession();
    if(!session?.access_token){state.partnerStorefrontAccess=false;return wasActive;}
    const response=await fetch((C.SUPABASE_URL||'').replace(/\/$/,'')+'/functions/v1/partner-storefront-invitations',{method:'POST',headers:{'Content-Type':'application/json','apikey':C.SUPABASE_ANON_KEY,'Authorization':'Bearer '+session.access_token},body:JSON.stringify({action:'portal_status'})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||'Partner access check failed');
    state.partnerStorefrontAccess=!!result.eligible;
  }catch(error){console.warn('Partner storefront access check failed:',error?.message||error);state.partnerStorefrontAccess=false;}
  return wasActive!==!!state.partnerStorefrontAccess;
}
setInterval(async()=>{
  if(!authUser)return;
  const results=await Promise.all([syncNewsroomAccess(),syncPartnerStorefrontAccess()]);
  // Do not redraw the dashboard while the seller is filling in a listing; render() replaces #modalRoot and would dismiss the open form.
  if(results.some(Boolean)&&state.view==='dashboard'&&!document.getElementById('listingForm'))render();
},30000);

async function loadAuth(){
  if(!sb){render();return}
  const params=new URLSearchParams(window.location.search);
  const publicSharedLink=params.get("shared")==="1"||params.get("shared")==="listing"||params.get("public")==="1"||!!params.get("listing");
  const recoveryUrl=params.get("reset")==="1"||window.location.pathname==="/update-password"||/type=recovery/i.test(window.location.search+" "+window.location.hash);
  if(recoveryUrl)passwordRecoveryPending=true;
  try{
    // Resolve the persisted Supabase session before showing signed-out controls.
    // This prevents the brief login/join flash on page refresh.
    const {data}=await sb.auth.getSession();
    authUser=data.session?.user||null;
    await loadProfile();
    if(passwordRecoveryPending){state.view="marketplace";render();return}
    if(publicSharedLink)state.view="marketplace";
    // Show the app as soon as auth is known; the remaining data sync can finish
    // in the background without delaying the first usable page.
    render();
    await flushHarvestMissedCalls();
    await syncNewsroomAccess();
    const partnerAccessChanged=await syncPartnerStorefrontAccess();
    if(partnerAccessChanged&&state.view==='dashboard')render();
    await syncListings();
    await startMarketplacePresence();
    if(publicSharedLink)await ensureSharedListing();
    await syncFeatured();
    await syncFavourites();
    await syncNotifications();
    await syncPayments();
    await syncRewards();
    await syncProfessionalSellers();
    await syncSellerPerformance();
    await syncListingPerformance();
    await syncAdminRewards();
    await syncVerificationRequests();
    await syncAdvertising();
    render();
    if(authUser&&!publicSharedLink){
      try{
        const pendingChat=JSON.parse(localStorage.getItem(HH_ACTIVE_CHAT_KEY)||"null");
        if(pendingChat?.id&&pendingChat.userId===authUser.id)await openChat(pendingChat.id,{id:pendingChat.listingId||null,title:pendingChat.title||"HarvestHome listing"});
        else if(localStorage.getItem("hh_listing_modal_open")==="1")listingModal();
        else if(pendingChat?.id)localStorage.removeItem(HH_ACTIVE_CHAT_KEY);
      }catch(error){console.warn("Previous workspace could not be restored:",error?.message||error)}
    }
  }catch(error){
    console.warn("HarvestHome startup sync failed:",error?.message||error);
    // Always release the initial screen if the session or a data request fails.
    render();
    if(authUser){
      try{
        const pendingChat=JSON.parse(localStorage.getItem(HH_ACTIVE_CHAT_KEY)||"null");
        if(pendingChat?.id&&pendingChat.userId===authUser.id)await openChat(pendingChat.id,{id:pendingChat.listingId||null,title:pendingChat.title||"HarvestHome listing"});
        else if(localStorage.getItem("hh_listing_modal_open")==="1")listingModal();
        else if(pendingChat?.id)localStorage.removeItem(HH_ACTIVE_CHAT_KEY);
      }catch(restoreError){console.warn("Previous workspace could not be restored:",restoreError?.message||restoreError)}
    }
  }
}
async function syncPayments(){
  if(!sb||!authUser)return false;
  if(state.paymentsLoading)return false;
  state.paymentsLoading=true;
  state.paymentsSyncError="";
  try{
    // Load the complete history in pages. The former .limit(100) silently
    // hid older payment attempts and made the admin count look like a total.
    const pageSize=500,rows=[];
    for(let offset=0;offset<10000;offset+=pageSize){
      const {data,error}=await sb.from("payments")
        .select("*")
        .order("created_at",{ascending:false})
        .range(offset,offset+pageSize-1);
      if(error)throw error;
      const page=data||[];
      rows.push(...page);
      if(page.length<pageSize)break;
      if(offset+pageSize>=10000)throw new Error("Payment history is larger than the safe page limit. Please contact support before relying on the displayed total.");
    }

    // Enrich payment rows separately so an optional profile/listing relationship
    // cannot make the entire payment table disappear from the admin dashboard.
    const profileIds=[...new Set(rows.flatMap(p=>[p.user_id,p.seller_id]).filter(Boolean).map(String))];
    const listingIds=[...new Set(rows.map(p=>p.listing_id).filter(Boolean).map(String))];
    const profilesById={},listingsById={};
    if(profileIds.length){
      try{
        const result=await sb.from("profiles").select("id,full_name").in("id",profileIds);
        if(!result.error)(result.data||[]).forEach(p=>{profilesById[String(p.id)]=p});
        else console.warn("Payment payer names could not be loaded:",result.error.message);
      }catch(e){console.warn("Payment payer name enrichment skipped:",e.message)}
    }
    if(listingIds.length){
      try{
        const result=await sb.from("listings").select("id,title,seller_id").in("id",listingIds);
        if(!result.error)(result.data||[]).forEach(l=>{listingsById[String(l.id)]=l});
        else console.warn("Payment listing names could not be loaded:",result.error.message);
      }catch(e){console.warn("Payment listing enrichment skipped:",e.message)}
    }
    state.payments=rows.map(p=>({
      ...p,
      profiles:profilesById[String(p.user_id||"")]||null,
      listings:listingsById[String(p.listing_id||"")]||null
    }));
    state.paymentsLoadedCount=rows.length;
    state.paymentsLastSyncedAt=Date.now();
    state.paymentsSyncError="";
    return true;
  }catch(e){
    state.paymentsSyncError=e?.message||"Payment history could not be loaded.";
    console.warn("Supabase payments sync failed:",state.paymentsSyncError);
    return false;
  }finally{
    state.paymentsLoading=false;
  }
}
function notificationUnreadCount(){if(!authUser)return 0;const mine=json(KEYS.sellerListings,[]).filter(x=>String(x.seller_id)===String(authUser.id));return notificationFeed(mine).filter(n=>!n.is_read).length}
function header(){let u=user(),pro=professionalStatus();return `<header class="site-header"><div class="container nav-wrap"><button class="brand" data-a="home"><span class="brand-mark"><img src="/favicon.svg?v=2" alt=""></span><span><strong>HarvestHome</strong><small>International marketplace</small></span></button><nav class="desktop-nav"><button data-a="home">Marketplace</button><button data-scroll="categories">Categories</button><button data-scroll="how">How it works</button><button data-scroll="about">About</button><a href="/partners.html" class="news-nav-link">🤝 Partners</a><a href="/domains.html" class="news-nav-link">🌐 Register a Domain</a><a href="/news-insights.html" class="news-nav-link">📰 News &amp; Insights</a><a href="/paystack-storefront-setup" class="news-nav-link">🛍️ Paystack Storefront Setup</a></nav><button class="menu-toggle" type="button" data-menu-toggle aria-label="Open website menu" aria-controls="siteMenu" aria-expanded="false"><span></span><span></span><span></span></button><div class="nav-actions"><select id="countryTop" aria-label="Country">${options(C.SUPPORTED_COUNTRIES.map(x=>x.name),state.country)}</select>${u?`<button class="ghost-btn account-btn" data-a="dashboard">${u.avatar_url?`<img class="nav-avatar" src="${esc(u.avatar_url)}" alt="">`:``}My account${pro.verified?` <span class="status-pill approved">🏆 Verified Pro</span>`:""}${pro.active?` <span class="status-pill approved">⭐ Pro</span>`:""}</button><button class="ghost-btn" data-a="notifications" aria-label="Notifications">🔔${notificationUnreadCount()?` <span class="status-pill approved">${notificationUnreadCount()}</span>`:""}</button>${(u.role==="Admin"||u.role==="Moderator")?`<button class="ghost-btn" data-a="admin">Moderation</button>`:""}<button class="primary-btn small" data-a="logout">Logout</button>`:`<button class="ghost-btn" data-a="login">Login</button><button class="primary-btn small" data-a="signup">Join</button>`}</div><nav id="siteMenu" class="site-menu" aria-label="Website menu" hidden><a href="/domains.html" data-menu-close>🌐 Register a Domain</a><a href="/news-insights.html" data-menu-close>News &amp; Insights</a><a href="/paystack-storefront-setup" data-menu-close>🛍️ Paystack Storefront Setup</a><a href="/about.html" data-menu-close>About HarvestHome &amp; Rewards</a><a href="/advertise.html" data-menu-close>Advertise with us</a><a href="/partnerships.html" data-menu-close>Partnerships</a><a href="/partners.html" data-menu-close>🤝 Official Partners</a><a href="/user-guide.html" data-menu-close>📘 Buyer &amp; Seller User Guide</a><button type="button" data-scroll="how" data-menu-close>How it works</button><button type="button" data-scroll="markets" data-menu-close>Explore markets</button><a href="/content-safety.html" data-menu-close>Content &amp; Safety</a><a href="/terms.html" data-menu-close>Terms &amp; Conditions</a><a href="/privacy.html" data-menu-close>Privacy Policy</a><a href="mailto:${SUPPORT_EMAIL}?subject=HarvestHome%20Support%20Enquiry" data-menu-close>Contact &amp; Support</a><div class="hh-appearance-setting"><label for="appearancePreference">Appearance</label><select id="appearancePreference" aria-label="Choose website appearance"><option value="light">☀️ Light mode</option><option value="dark">🌙 Dark mode</option><option value="system">⚙️ Follow device settings</option></select></div></nav></div></header>`}
function sharedListingPage(listingId){const l=state.sharedListing;if(!l||String(l.id)!==String(listingId)){const checked=state.sharedListingChecked;return `${header()}<section class="section"><div class="container"><div class="dashboard-callout"><span class="eyebrow">🌿 HarvestHome shared listing</span><h2>${checked?"Shared listing unavailable":"Loading shared listing…"}</h2><p>${checked?"This listing is unavailable, has been removed, or is no longer approved for public sharing.":"Please wait while HarvestHome loads the exact listing that was shared with you."}</p>${checked?`<button class="primary-btn" data-a="home">Browse HarvestHome</button>`:""}</div></div></section>${footer()}`;}const signedIn=!!user();return `${header()}<section class="section" style="padding:24px 0 8px"><div class="container"><div class="dashboard-callout" style="margin:0;border-left:4px solid #1d6f42"><span class="eyebrow">🌿 HarvestHome shared listing</span><h2 style="margin:6px 0 8px">${esc(l.title)}</h2><p>This approved listing was shared from HarvestHome.</p></div>${signedIn?`<div class="dashboard-callout" style="margin-top:14px"><b>Ready to ask the seller a question?</b><p style="margin:5px 0 10px">You are signed in. Start a private chat with the seller directly from this listing.</p><button class="primary-btn" data-contact="${esc(l.id)}">💬 Chat seller now</button></div>`:`<div class="dashboard-callout" style="margin-top:14px"><b>Interested in this listing?</b><p style="margin:5px 0 10px">Create a free HarvestHome account to contact the seller, save listings and continue your search.</p><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="primary-btn" data-a="signup">Create free account</button><button class="outline-btn" data-a="login">Login</button><button class="ghost-btn" data-fav="${esc(l.id)}">♡ Save listing</button></div></div>`}<div style="margin-top:18px">${card(l)}</div><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px"><button class="primary-btn" data-a="home">Browse marketplace</button><button class="outline-btn" data-share-listing="${esc(l.id)}">↗ Share this listing</button></div></div></section>${footer()}`}function advertisingBlock(){
  const ads=(state.advertisingCampaigns||[]).filter(c=>c.placement==='homepage'||c.placement==='marketplace').slice(0,2);
  if(!ads.length)return '';
  return `<section class="section hh-sponsored-section" aria-label="Sponsored businesses" style="padding:12px 0 4px"><div class="container"><div style="display:grid;gap:10px">${ads.map(c=>`<article class="hh-sponsored-card" data-ad-impression="${esc(c.id)}" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid #e2e9e2;border-radius:14px;padding:13px 16px">
    ${c.image_url?`<img src="${esc(c.image_url)}" alt="${esc(c.business_name)}" loading="lazy" style="width:88px;height:68px;object-fit:cover;border-radius:10px">`:''}
    <div style="flex:1;min-width:180px"><span class="eyebrow" style="font-size:10px;margin:0 0 3px">Sponsored</span><h3 style="font-size:16px;line-height:1.3;margin:0 0 3px">${esc(c.headline||c.business_name)}</h3>${c.description?`<p style="font-size:13px;color:#68746d;margin:0">${esc(c.description)}</p>`:''}</div>
    ${c.target_url?`<a class="outline-btn" data-ad-click="${esc(c.id)}" target="_blank" rel="noopener noreferrer" href="${esc(c.target_url)}" style="text-decoration:none">Learn more →</a>`:''}
  </article>`).join('')}</div></div></section>`;
}
function marketplace(){let ls=filtered();const featured=listings().filter(l=>(l.country||"Nigeria")===state.country).sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0));return `${header()}${false?`<section class="section" style="padding:24px 0 8px"><div class="container"><div class="dashboard-callout" style="margin:0;border-left:4px solid #1d6f42"><span class="eyebrow">🌿 HarvestHome Professional Services</span><h2 style="margin:6px 0 8px">Grow your presence on HarvestHome</h2><p>Professional tools designed to help sellers present their listings, build trust and reach more buyers.</p><div class="trust-grid" style="margin-top:16px"><div><h3>⭐ Featured Listing</h3><p>Give your approved listing greater visibility in the marketplace.</p><b>₦2,000</b></div><div><h3>✅ Seller Verification</h3><p>Apply for HarvestHome seller verification and display your verified status.</p><b>₦5,000</b></div><div><h3>💼 Professional Seller</h3><p>Access professional seller benefits for 30 days.</p><b>₦10,000 · 30 days</b></div><div><h3>🏆 Verified Professional Seller</h3><p>Permanent HarvestHome professional verification status for eligible sellers.</p><b>₦250,000 · Permanent</b></div></div><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px"><button class="primary-btn" data-scroll="categories">Browse marketplace</button><button class="outline-btn" data-scroll="about">Learn about HarvestHome</button></div><small class="demo-note" style="display:block;margin-top:12px">Payments are processed securely through Paystack. Verification is a HarvestHome platform status and does not by itself guarantee ownership or authenticity of a listing.</small></div></div></section>`:""}<section class="hero hh-identity-hero" data-hh-hero data-theme="marketplace"><div class="container hero-grid"><div class="hero-copy"><span class="eyebrow" id="hhHeroEyebrow">🌍 Global marketplace</span><h1 aria-live="polite"><span id="hhHeroTitle">Buy, sell &amp; lease</span> <span id="hhHeroAccent">what matters.</span></h1><p id="hhHeroDescription">Discover houses, land, products and farm produce across markets around the world.</p><div class="hero-search"><input id="searchInput" value="${esc(state.search)}" placeholder="Search property, land, tractors, produce..."><button class="primary-btn" data-a="search">Search</button></div><div class="quick-stats"><span><b>${C.SUPPORTED_COUNTRIES.length}</b> launch markets</span><span><b>7+</b> categories</span><span><b>1</b> global platform</span></div></div><div class="hero-card"><div class="hero-card-icon" id="hhHeroCardIcon">🌎</div><h3 id="hhHeroCardTitle">One marketplace. Many markets.</h3><p id="hhHeroCardDescription">Start in Nigeria and discover opportunities across international markets.</p><a class="outline-btn" id="hhHeroCardLink" href="#categories">Browse categories →</a></div></div></section>
${advertisingBlock()}<section class="filters-section"><div class="container filter-bar"><select id="countryFilter">${options(C.SUPPORTED_COUNTRIES.map(x=>x.name),state.country)}</select><select id="locationFilter">${options(C.LOCATIONS[state.country]||["All locations"],state.location)}</select><select id="categoryFilter">${options(C.CATEGORIES,state.category)}</select><select id="modeFilter">${options(C.MODES,state.mode)}</select><input id="priceMinFilter" type="number" min="0" inputmode="numeric" placeholder="Min price" value="${state.priceMin}"><input id="priceMaxFilter" type="number" min="0" inputmode="numeric" placeholder="Max price" value="${state.priceMax}"><select id="sortFilter"><option value="featured" ${state.sort==="featured"?"selected":""}>Featured first</option><option value="newest" ${state.sort==="newest"?"selected":""}>Newest first</option><option value="price_low" ${state.sort==="price_low"?"selected":""}>Price: low to high</option><option value="price_high" ${state.sort==="price_high"?"selected":""}>Price: high to low</option></select><button class="clear-btn" data-a="clear">Clear</button></div></section>
<section class="section" id="categories"><div class="container"><div class="section-heading"><div><span class="eyebrow">Explore</span><h2>Browse categories</h2></div><span class="result-count">${ls.length} results in ${esc(state.country)}</span></div><div class="hh-category-grid" aria-label="Browse marketplace categories">${cat("Houses","Houses","photo-160059 overlaid","Houses")}${cat("Land","Land","photo-150038","Land")}${cat("Products","Products","photo-152327","Products")}${cat("Equipment","Equipment","photo-158109","Equipment")}${cat("Farm Produce","Farm Produce","photo-154042","Farm Produce")}${cat("Commercial Property","Commercial Property","photo-148640","Commercial Property")}${cat("Vehicles & Machinery","Vehicles & Machinery","photo-149214","Vehicles & Machinery")}${cat("Agricultural Services","Agricultural Services","photo-162524","Agricultural Services")}${cat("Professional Skill Work","Professional Skill Work","photo-152173","Professional Skill Work")}</div></div></section>
<section class="section listings-section" id="featured-listings"><div class="container"><div class="section-heading"><div><span class="eyebrow">Marketplace</span><h2>Marketplace listings</h2><p class="section-subtitle">All approved seller listings appear here. Featured promotions receive an additional highlight; payment determines the publication period.</p></div><span class="result-count">${ls.length} listings</span></div><div class="listing-grid">${ls.map(card).join("")||(state.featuredListings.length?empty():"<div class=\"empty-state\"><div>🏡</div><h3>No approved listings available right now</h3><p>New listings will appear here as soon as they are approved.</p></div>")}</div></div></section>
<section class="section hh-partner-section" id="official-partners"><div class="container"><div class="hh-partner-banner"><div class="hh-partner-copy"><span class="hh-partner-eyebrow">🤝 HarvestHome partner network</span><h2>Discover our official business partners</h2><p>Meet approved businesses and explore their dedicated storefronts. Their approved listings also appear across our regular marketplace categories and search.</p><a class="hh-partner-cta" href="/partners.html">Explore partners <span aria-hidden="true">→</span></a></div><div class="hh-partner-visual" aria-hidden="true"><img src="https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&amp;fit=crop&amp;w=900&amp;q=85" alt="" loading="lazy"><span class="hh-partner-visual-tag">A network built on trust</span></div></div></div></section>
<section class="hh-home-news" id="homepage-news" aria-labelledby="homepage-news-title">
<div class="hh-news-inner container">
<div class="hh-news-masthead"><div class="hh-news-heading">
<span class="hh-news-kicker"><span class="hh-news-live-dot" aria-hidden="true"></span> 📰 From our newsroom</span>
<h2 id="homepage-news-title">Latest News <em>&amp; Insights</em></h2>
<p>Useful stories and updates from Africa and around the world.</p>
</div><a class="hh-news-all" href="/news-insights.html">View all news <span aria-hidden="true">→</span></a></div>
<div class="hh-news-rule" aria-hidden="true"><span></span></div>
<div id="homepage-news-status" class="hh-news-status demo-note" role="status" aria-live="polite">Loading the latest published stories…</div>
<div id="homepage-news-grid" class="hh-home-news-grid"></div>
<div class="hh-news-footerline"><span>HARVESTHOME · NEWS &amp; INSIGHTS</span><span>AFRICA AND THE WORLD</span></div>
</div></section>
<div id="hh-guide-slot"></div>
<section class="country-strip" id="markets"><div class="container"><span class="eyebrow">Explore markets</span><h2>HarvestHome around the world</h2><div class="country-grid">${C.SUPPORTED_COUNTRIES.map(x=>`<button data-country="${esc(x.name)}"><b>${flag(x.code)}</b><span>${esc(x.name)}</span><small>${esc(x.currency)} · ${esc(x.symbol)}</small></button>`).join("")}</div></div></section>
<section class="section" id="about"><div class="container"><div class="section-heading"><div><span class="eyebrow">About HarvestHome</span><h2>Why HarvestHome exists</h2></div></div><div class="trust-grid"><div><h3>Our purpose</h3><p>HarvestHome is a marketplace built to help people discover, sell, buy and lease property, land, products and farm produce in one trusted place.</p><p>We want sellers to reach more genuine buyers while giving buyers a simpler way to compare opportunities by market, location and currency.</p></div><div><h3>Our goals</h3><ul><li>Connect buyers and sellers across local and international markets.</li><li>Give sellers practical tools to publish and manage listings.</li><li>Use moderation and seller identity information to improve marketplace trust.</li><li>Reward useful seller participation, recommendations and new buyer referrals.</li><li>Build sustainable revenue through optional seller services, payments and advertising.</li></ul></div></div><div class="dashboard-callout" style="margin-top:24px"><b>🏆 HarvestHome reward programme</b><p>Participation earns points. A buyer recommendation gives the seller 5 recommendation points. A verified unique buyer referral gives the seller 10 referral points and counts as one buyer.</p><p><b>Qualification guide:</b> 100 total points or 10 unique buyer referrals = Reward Qualified. 250 total points or 25 unique buyer referrals = Gold level. Rewards are issued according to the active HarvestHome reward campaign and budget.</p></div></div></section><section class="trust-section" id="how"><div class="container trust-grid"><div><span class="eyebrow">Built to scale</span><h2>One trusted marketplace for local and international opportunities.</h2><p>HarvestHome keeps the same simple experience while making countries, currencies and locations part of the marketplace from the start.</p></div><div class="trust-items"><div><span>✓</span><b>Multi-country search</b><small>Switch markets without leaving HarvestHome.</small></div><div><span>✓</span><b>Multi-currency listings</b><small>Display prices in the currency of each market.</small></div><div><span>✓</span><b>Local account tools</b><small>Buyers and sellers can manage activity from one account.</small></div></div></div></section>${footer()}`}
function cat(label,title,imageKey,value){
 const photos={
  Houses:"https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=600&q=80",
  Land:"https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=600&q=80",
  Products:"https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=600&q=80",
  Equipment:"https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?auto=format&fit=crop&w=600&q=80",
  "Farm Produce":"https://images.unsplash.com/photo-1540420773420-3366772f4999?auto=format&fit=crop&w=600&q=80",
  "Commercial Property":"https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=600&q=80",
  "Vehicles & Machinery":"https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=600&q=80",
  "Agricultural Services":"https://images.unsplash.com/photo-1625246333195-78d9c38ad449?auto=format&fit=crop&w=600&q=80",
  "Professional Skill Work":"https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=600&q=80"
 };
 return `<button class="category-card hh-category-card" data-cat="${esc(value)}"><img src="${photos[label]}" alt="" loading="lazy" decoding="async"><span class="hh-category-title">${esc(title)}</span></button>`;
}
function flag(c){return ({NG:"🇳🇬",GH:"🇬🇭",KE:"🇰🇪",ZA:"🇿🇦",GB:"🇬🇧",US:"🇺🇸",CA:"🇨🇦",AE:"🇦🇪"}[c]||"🌍")}
function filtered(){let q=state.search.toLowerCase().trim();const terms=q.split(/\s+/).filter(Boolean);const min=state.priceMin===""?null:Number(state.priceMin);const max=state.priceMax===""?null:Number(state.priceMax);const rows=listings().filter(l=>(l.status||"approved")==="approved"&&(l.country||"Nigeria")===state.country&&(!terms.length||terms.every(t=>`${l.title} ${l.category} ${l.location} ${l.description} ${l.seller}`.toLowerCase().includes(t)))&&(state.location==="All locations"||l.location===state.location)&&(state.category==="All categories"||normalizeCategory(l.category)===normalizeCategory(state.category))&&(state.mode==="All"||l.mode===state.mode)&&(min===null||Number(l.price||0)>=min)&&(max===null||Number(l.price||0)<=max));return rows.sort((a,b)=>state.sort==="newest"?new Date(b.created_at||0)-new Date(a.created_at||0):state.sort==="price_low"?Number(a.price||0)-Number(b.price||0):state.sort==="price_high"?Number(b.price||0)-Number(a.price||0):Number(isFeatured(b))-Number(isFeatured(a)))}
function openListingMediaViewer(listingId,index=0){
  const l=listings().find(x=>String(x.id)===String(listingId));
  if(!l)return;
  const imgs=(l.images||[]).filter(x=>x&&x.data);
  const media=[...imgs.map(x=>({type:"image",data:x.data})),...(l.video?.data?[{type:"video",data:l.video.data}]:[])];
  if(!media.length)return;
  let current=Math.max(0,Math.min(Number(index)||0,media.length-1));
  const renderMedia=()=>{
    const m=media[current];
    return m.type==="video"
      ? `<video controls autoplay playsinline src="${esc(m.data)}" style="max-width:100%;max-height:72vh;border-radius:12px;background:#000"></video>`
      : `<img src="${esc(m.data)}" alt="${esc(l.title)} media ${current+1}" style="max-width:100%;max-height:72vh;object-fit:contain;border-radius:12px;background:#111">`;
  };
  $("#modalRoot").innerHTML=`<div class="modal-backdrop" style="z-index:1000"><div class="modal wide" style="max-width:1000px;background:#111;color:#fff;padding:16px">
    <button class="modal-close" data-close style="color:#fff">×</button>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px"><div><b>${esc(l.title)}</b><small style="display:block;opacity:.75;margin-top:3px">${current+1} of ${media.length} · Tap the arrows to view all media</small></div></div>
    <div id="listingMediaViewer" style="display:flex;align-items:center;justify-content:center;gap:10px;min-height:300px">
      <button class="outline-btn" id="mediaPrev" style="color:#fff;border-color:#777">‹</button>
      <div id="mediaViewerStage" style="flex:1;text-align:center">${renderMedia()}</div>
      <button class="outline-btn" id="mediaNext" style="color:#fff;border-color:#777">›</button>
    </div>
    <div style="text-align:center;margin-top:10px;font-size:12px;opacity:.75">🔍 Clicked media is shown larger for clearer viewing.</div>
  </div></div>`;
  const update=()=>{
    $("#mediaViewerStage").innerHTML=renderMedia();
    const label=$("#listingMediaViewer")?.parentElement?.querySelector("small");
    if(label)label.textContent=`${current+1} of ${media.length} · Tap the arrows to view all media`;
  };
  $("#mediaPrev")?.addEventListener("click",()=>{current=(current-1+media.length)%media.length;update()});
  $("#mediaNext")?.addEventListener("click",()=>{current=(current+1)%media.length;update()});
  $("[data-close]")?.addEventListener("click",close);
}
function updateMarketplacePresenceUI(){
  queryAll("[data-seller-presence]").forEach(badge=>{
    const online=marketplaceOnlineSellers.has(String(badge.dataset.sellerPresence||""));
    const listingId=String(badge.dataset.presenceListing||"");
    badge.hidden=!authUser?.id;
    badge.className="hh-listing-presence "+(online?"is-online":"is-offline");
    badge.innerHTML='<span class="hh-presence-dot" aria-hidden="true"></span>'+(online?"Seller Online":"Seller Offline");
    const chatButton=queryAll("[data-contact-label]").find(button=>String(button.dataset.contactLabel||"")===listingId);
    if(chatButton)chatButton.textContent=online?"Chat seller":"Drop a message";
  });
  updateHarvestCallHint();
}
function updateHarvestCallHint(){
  const hint=$("#hhCallHint");if(!hint)return;
  if(!activeChatPeerId){hint.textContent="Open this chat to receive calls from the other participant.";return}
  const online=marketplaceOnlineSellers.has(String(activeChatPeerId));
  hint.textContent=online?"The other participant is online. Both people must stay connected for a live call.":"The other participant is offline. You can leave a message; if a call is unanswered, a missed-call note will be saved in this chat for them to see when they return.";
}
function refreshMarketplacePresenceState(){
  if(!marketplacePresenceChannel)return;
  const snapshot=marketplacePresenceChannel.presenceState?.()||{};
  const online=new Set();
  Object.values(snapshot).flat().forEach(meta=>{const id=String(meta?.user_id||"");if(id)online.add(id)});
  marketplaceOnlineSellers.clear();online.forEach(id=>marketplaceOnlineSellers.add(id));
  updateMarketplacePresenceUI();
}
async function startMarketplacePresence(){
  if(!sb)return;
  const currentUserId=authUser?.id||null;
  if(marketplacePresenceChannel&&marketplacePresenceUserId===currentUserId)return;
  if(marketplacePresenceRefresh){clearInterval(marketplacePresenceRefresh);marketplacePresenceRefresh=null;}
  const old=marketplacePresenceChannel;marketplacePresenceChannel=null;marketplacePresenceUserId=currentUserId;
  if(old){try{await sb.removeChannel(old)}catch(error){console.warn("Marketplace presence cleanup skipped:",error?.message||error)}}
  marketplaceOnlineSellers.clear();updateMarketplacePresenceUI();
  if(!currentUserId)return;
  const channel=sb.channel("hh-marketplace-presence-v1",{config:{private:true,presence:{key:currentUserId}}});
  channel.on("presence",{event:"sync"},refreshMarketplacePresenceState);
  channel.on("presence",{event:"join"},refreshMarketplacePresenceState);
  channel.on("presence",{event:"leave"},refreshMarketplacePresenceState);
  marketplacePresenceChannel=channel;
  channel.subscribe(async status=>{
    if(status==="SUBSCRIBED"){
      if(authUser?.id&&marketplacePresenceChannel===channel){
        try{
          await channel.track({user_id:authUser.id,online_at:new Date().toISOString()});
          marketplacePresenceRefresh=setInterval(()=>{
            if(document.visibilityState!=="hidden"&&authUser?.id&&marketplacePresenceChannel===channel){
              channel.track({user_id:authUser.id,online_at:new Date().toISOString()}).catch(error=>console.warn("Marketplace presence refresh skipped:",error?.message||error));
            }
          },25000);
        }catch(error){console.warn("Marketplace presence could not be published:",error?.message||error)}
      }
      refreshMarketplacePresenceState();
    }else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"||status==="CLOSED"){
      if(marketplacePresenceChannel===channel){marketplaceOnlineSellers.clear();updateMarketplacePresenceUI();}
    }
  });
}
async function stopMarketplacePresence(){
  if(marketplacePresenceRefresh){clearInterval(marketplacePresenceRefresh);marketplacePresenceRefresh=null;}
  const channel=marketplacePresenceChannel;marketplacePresenceChannel=null;marketplacePresenceUserId=null;
  if(channel){try{if(authUser?.id)await channel.untrack();await sb.removeChannel(channel)}catch(error){console.warn("Marketplace presence shutdown skipped:",error?.message||error)}}
  marketplaceOnlineSellers.clear();updateMarketplacePresenceUI();
}
function card(l){
  const u=user(),f=json(KEYS.favourites,{}),fav=u&&(f[u.email]||[]).includes(l.id);
  const imgs=(l.images||[]).filter(x=>x&&x.data);
  const img=imgs[0]?.data;
  const fallbackIcon=l.emoji||({Houses:"🏠",Land:"🌍",Equipment:"🚜","Farm Produce":"🌾"}[l.category]||"📦");
  const featuredListing=isFeatured(l.id);
  return `<article class="listing-card${featuredListing?" is-featured":""}" data-view-listing="${esc(l.id)}">
    <div class="listing-image ${slug(l.category)}" style="padding:0;overflow:hidden;position:relative">
      ${l.is_sold?'<span class="hh-sold-badge" style="position:absolute;top:12px;left:12px;z-index:8;background:#991b1b;color:#fff;padding:7px 12px;border-radius:7px;font-size:12px;font-weight:900;letter-spacing:.08em;box-shadow:0 2px 8px rgba(0,0,0,.2)">SOLD</span>':""}
      ${img?`<img src="${esc(img)}" alt="${esc(l.title)}" loading="lazy" decoding="async" style="width:100%;height:220px;object-fit:cover;display:block">`:`<div style="height:220px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:linear-gradient(135deg,#f5f7f2,#e9efe6);color:#49634f;text-align:center"><span style="font-size:54px">${fallbackIcon}</span><b style="font-size:14px">Photo not available</b></div>`}
      <button class="heart ${fav?"active":""}" data-fav="${esc(l.id)}" aria-label="${fav?"Remove from":"Add to"} favourites">${fav?"♥":"♡"}</button>
      <span class="mode-pill">${esc(l.mode||"Sale")}</span>${featuredListing?'<span class="hh-featured-ribbon">★ FEATURED</span>':""}
    </div>
    <div class="listing-body">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span class="listing-category">${esc(displayCategory(l.category))}</span>
        ${l.sellerVerified?'<span class="trust-badge verified">✓ Verified seller</span>':""}
      </div>
      <h3>${esc(l.title)}</h3>
      <p class="location">📍 ${esc(l.location)} · ${esc(l.country)}</p>
      <div class="listing-bottom"><strong>${money(l.price,l.currency||countryInfo().currency)}</strong>${imgs.length||l.video?'<span>📷 '+(imgs.length+(l.video?1:0))+' media</span>':""}</div>
      <button type="button" class="primary-btn full" data-view-details="${esc(l.id)}" style="margin-top:12px">View Details</button>
    </div>
  </article>`;
}

function openListingDetails(listingId){
  const l=listings().find(x=>String(x.id)===String(listingId));
  if(!l){toast("This listing is no longer available.",true);return}
  const imgs=(l.images||[]).filter(x=>x&&x.data);
  const sellerOnline=!!l.seller_id&&marketplaceOnlineSellers.has(String(l.seller_id));
  const gallery=imgs.length
    ? imgs.map((item,index)=>`<button type="button" data-detail-media="${index}" style="padding:0;border:0;border-radius:10px;overflow:hidden;background:#f3f5f1;cursor:zoom-in"><img src="${esc(item.data)}" alt="${esc(l.title)} photo ${index+1}" loading="lazy" style="display:block;width:100%;height:120px;object-fit:cover"></button>`).join("")
    : '<div class="dashboard-callout">📷 No photographs have been added to this listing.</div>';
  const phone=l.contact_phone?String(l.contact_phone).replace(/[^0-9+]/g,""):"";
  $("#modalRoot").innerHTML=`<div class="modal-backdrop" style="z-index:999"><div class="modal wide" style="max-width:900px;max-height:90vh;overflow:auto">
    <button class="modal-close" data-close aria-label="Close">×</button>
    <span class="eyebrow">${esc(displayCategory(l.category))} · ${esc(l.mode||"Sale")}</span>
    <h2 style="margin:8px 36px 8px 0">${esc(l.title)}</h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 16px">
      ${l.is_sold?'<span class="status-pill rejected">Sold</span>':""}
      ${isFeatured(l.id)?'<span class="trust-badge">★ Featured</span>':""}
      ${l.sellerVerified?'<span class="trust-badge verified">✓ Verified seller</span>':""}
      ${l.professionalSeller?'<span class="trust-badge pro">🏆 Verified Professional Seller</span>':""}
      ${l.partnerStorefrontSlug?'<a class="trust-badge" href="/partner-storefront.html?slug='+encodeURIComponent(l.partnerStorefrontSlug)+'">🤝 Official Partner</a>':""}
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;margin:12px 0">${gallery}</div>
    ${l.video?.data?`<video controls playsinline preload="metadata" src="${esc(l.video.data)}" style="width:100%;max-height:360px;border-radius:12px;background:#111;margin:8px 0"></video>`:""}
    <div class="dashboard-callout" style="margin:14px 0">
      <div style="font-size:24px;font-weight:900;color:#176b3b">${money(l.price,l.currency||countryInfo().currency)}</div>
      <div style="margin-top:6px">📍 ${esc(l.location)} · ${esc(l.country)}</div>
      <div style="margin-top:4px">${esc(l.mode||"Sale")} · ${esc(l.category||"Listing")}</div>
    </div>
    <h3>About this listing</h3>
    <p style="white-space:pre-line;line-height:1.7">${esc(l.description||"No description provided.")}</p>
    <hr style="border:0;border-top:1px solid #e5e7eb;margin:18px 0">
    <h3>Seller information</h3>
    <p>👤 <strong>${esc(l.seller||"HarvestHome Seller")}</strong></p>
    <p><span class="hh-listing-presence ${sellerOnline?"is-online":"is-offline"}"><span class="hh-presence-dot"></span>${sellerOnline?"Seller Online":"Seller Offline"}</span></p>
    ${l.sellerVerified?'<p class="trust-badge verified">✓ Verified seller</p>':""}
    ${l.professionalSeller?'<p class="trust-badge pro">🏆 Verified Professional Seller</p>':""}
    <div class="listing-actions" style="margin-top:16px">
      ${phone?`<a class="primary-btn full" href="tel:${esc(phone)}">📞 Call Seller</a>`:""}
      <button type="button" class="outline-btn full" data-detail-contact>${sellerOnline?"Chat Seller":"Message Seller"}</button>
      <button type="button" class="ghost-btn full" data-detail-share>↗ Share Listing</button>
      ${l.seller_id?`<button type="button" class="ghost-btn full" data-detail-reviews>★ Seller Reviews & Ratings</button>`:""}
      <button type="button" class="ghost-btn full" data-detail-report>⚑ Report Listing</button>
      <a class="ghost-btn full" target="_blank" rel="noopener" href="${mapURL(l)}">📍 View Location on Map</a>
    </div>
    <small class="demo-note" style="display:block;margin-top:12px">Contact details are shown only when the seller has chosen to make their phone number public.</small>
  </div></div>`;
  $("#modalRoot [data-close]")?.addEventListener("click",close);
  $("#modalRoot .modal-backdrop")?.addEventListener("click",e=>{if(e.target.classList.contains("modal-backdrop"))close()});
  queryAll("[data-detail-media]").forEach(btn=>btn.addEventListener("click",()=>openListingMediaViewer(l.id,Number(btn.dataset.detailMedia||0))));
  $("#modalRoot [data-detail-contact]")?.addEventListener("click",()=>contact(l.id));
  $("#modalRoot [data-detail-share]")?.addEventListener("click",()=>shareListingSocial(l.id));
  $("#modalRoot [data-detail-reviews]")?.addEventListener("click",()=>openSellerReviews(l.seller_id,l.seller||"HarvestHome Seller"));
  $("#modalRoot [data-detail-report]")?.addEventListener("click",()=>reportListing(l.id));
}

function empty(){return `<div class="empty-state"><div>🔎</div><h3>No matching listings</h3><p>Try another market, location or search.</p><button class="primary-btn" data-a="clear">Clear filters</button></div>`}
function footer(){return `<footer><div class="container footer-grid"><div><div class="footer-brand"><img src="/favicon.svg?v=2" alt=""> <span>HarvestHome</span></div><p>The international marketplace for property, products and farm produce.</p></div><div><b>Markets</b>${C.SUPPORTED_COUNTRIES.slice(0,4).map(x=>`<button data-country="${esc(x.name)}">${flag(x.code)} ${esc(x.name)}</button>`).join("")}</div><div><b>HarvestHome</b><a href="/about.html">About & rewards</a><a href="/news-insights.html">📰 News &amp; Insights</a><a href="/partners.html">🤝 Official Partners</a><a href="/user-guide.html">📘 Buyer &amp; Seller User Guide</a><a href="/partnerships.html">Partnerships</a><button data-scroll="how">How it works</button><a href="/advertise.html" style="color:#0066ff;font-weight:800;">Advertise With Us</a><a href="/terms.html">Terms & Conditions</a><a href="/privacy.html">Privacy Policy</a><a href="/content-safety.html">Content & Safety Policy</a></div><div><b>Support</b><a href="mailto:${SUPPORT_EMAIL}?subject=HarvestHome%20Complaint%20or%20Enquiry">Complaints & enquiries</a><small>${esc(SUPPORT_EMAIL)}</small></div><div><b>Account</b><button data-a="login">Login</button><button data-a="signup">Create account</button></div></div><div class="container footer-bottom">© ${new Date().getFullYear()} HarvestHome · International marketplace · <a href="mailto:${SUPPORT_EMAIL}?subject=HarvestHome%20Complaint%20or%20Enquiry">Complaints & enquiries</a></div></footer>`}

async function syncAdvertising(){
  state.advertisingReport=[];
  if(!sb)return;
  try{
    const now=new Date().toISOString();
    const {data,error}=await sb.from("advertising_campaigns").select("*").eq("status","approved").lte("starts_at",now).gt("ends_at",now).order("created_at",{ascending:false});
    if(error)throw error;
    state.advertisingCampaigns=data||[];
    if(authUser&&["Admin","Moderator"].includes(user()?.role)){
      const stats=await sb.rpc("get_advertising_campaign_stats");
      const map=stats.error?{}:Object.fromEntries((stats.data||[]).map(x=>[String(x.campaign_id),x]));
      state.advertisingCampaigns=state.advertisingCampaigns.map(c=>({...c,impressions:Number(map[String(c.id)]?.impressions||0),clicks:Number(map[String(c.id)]?.clicks||0)}));
      try{
        const all=await sb.from("advertising_campaigns").select("*").order("created_at",{ascending:false});
        if(!all.error){
          state.advertisingReport=(all.data||[]).map(c=>{
            const impressions=Number(map[String(c.id)]?.impressions||0);
            const clicks=Number(map[String(c.id)]?.clicks||0);
            const start=new Date(c.starts_at).getTime(),end=new Date(c.ends_at).getTime(),time=Date.now();
            const campaignStatus=time<start?"Scheduled":time>=end?"Expired":"Live";
            const ctr=impressions?((clicks/impressions)*100):0;
            return {...c,impressions,clicks,ctr,campaignStatus};
          });
        }
      }catch(e){console.warn("Advertising report sync skipped:",e.message)}
    }
  }catch(e){console.warn("Advertising campaigns sync failed",e.message)}
  if(authUser){
    try{
      const {data,error}=await sb.from("advertising_requests").select("*").order("created_at",{ascending:false}).limit(100);
      if(error)throw error;
      state.advertisingRequests=data||[];
    }catch(e){console.warn("Advertising requests sync failed",e.message)}
  }else state.advertisingRequests=[];
}
async function recordAdvertisingEvent(campaignId,eventType){
  if(!sb||!campaignId)return;
  try{
    const {error}=await sb.rpc("record_advertising_event",{p_campaign_id:campaignId,p_event_type:eventType});
    if(error)console.warn("Advertising event could not be recorded:",error.message);
  }catch(e){
    console.warn("Advertising event could not be recorded:",e.message);
  }
}
function recordAdvertisingImpressions(){
  const key="hh_ad_impressions_"+new Date().toISOString().slice(0,10);
  const seen=json(key,[]);
  queryAll("[data-ad-impression]").forEach(el=>{
    const id=String(el.dataset.adImpression||"");
    if(id&&!seen.includes(id)){seen.push(id);recordAdvertisingEvent(id,"impression")}
  });
  put(key,seen);
}
async function reviewAdvertisingRequest(id,status){
  if(!sb||!authUser||!['Admin','Moderator'].includes(user()?.role))return;
  try{
    const request=state.advertisingRequests.find(x=>String(x.id)===String(id));
    if(status==="approved"){
      const defaults={Starter:15000,Business:50000,Premium:100000};
      const suggested=defaults[request?.package]||"";
      const raw=prompt("Set the approved advertising amount in NGN.\n\nPackage: "+(request?.package||"Custom")+(suggested?"\nSuggested starting amount: ₦"+suggested.toLocaleString():""),suggested?String(suggested):"");
      if(raw===null)return;
      const amount=Math.round(Number(String(raw).replace(/,/g,"").replace(/₦/g,"").trim()));
      if(!Number.isFinite(amount)||amount<=0){toast("Please enter a valid advertising amount.",true);return}
      const {error}=await sb.from("advertising_requests").update({
        status:"approved",
        approved_amount:amount,
        approved_at:new Date().toISOString(),
        payment_status:"unpaid",
        reviewed_at:new Date().toISOString(),
        reviewed_by:authUser.id
      }).eq("id",id);
      if(error)throw error;
      await syncAdvertising();render();toast("Advertising request approved at ₦"+amount.toLocaleString()+". The advertiser can now pay.");
      return;
    }
    const {error}=await sb.from("advertising_requests").update({
      status:"rejected",
      payment_status:"failed",
      reviewed_at:new Date().toISOString(),
      reviewed_by:authUser.id
    }).eq("id",id);
    if(error)throw error;
    await syncAdvertising();render();toast("Advertising request marked rejected.");
  }catch(e){toast(e.message||"Advertising request could not be updated.",true)}
}
async function uploadAdvertisingImage(file){
  if(!sb||!authUser||!file)return null;
  if(!file.type.startsWith("image/"))throw new Error("Please choose an image file.");
  if(file.size>5*1024*1024)throw new Error("Advertising image must be 5 MB or smaller.");
  const uploadFile=await optimizeListingImage(file);
  const ext=(uploadFile.name.split(".").pop()||"jpg").replace(/[^a-zA-Z0-9]/g,"").toLowerCase()||"jpg";
  const path=authUser.id+"/advertising/"+Date.now()+"-"+Math.random().toString(36).slice(2,8)+"."+ext;
  const up=await sb.storage.from("listing-media").upload(path,uploadFile,{upsert:false,contentType:uploadFile.type,cacheControl:"31536000"});
  if(up.error)throw up.error;
  return sb.storage.from("listing-media").getPublicUrl(path).data.publicUrl;
}
async function createAdvertisingCampaign(e){
  e.preventDefault();
  if(!sb||!authUser||!['Admin','Moderator'].includes(user()?.role))return;
  const form=e.target,d=Object.fromEntries(new FormData(form)),imageFile=form.querySelector('[name="image_file"]')?.files?.[0]||null;
  const submit=form.querySelector('button[type="submit"]');
  try{
    const requestId=String(d.advertising_request_id||"").trim();
    if(!requestId)throw new Error("Select a paid advertising request before publishing.");
    const {data:request,error:requestError}=await sb.from("advertising_requests").select("id,business_name,email,status,payment_status").eq("id",requestId).maybeSingle();
    if(requestError)throw requestError;
    if(!request)throw new Error("Advertising request not found.");
    if(request.status!=="approved"||request.payment_status!=="success")throw new Error("This advertising request has not been successfully paid.");
    const {data:payment,error:paymentError}=await sb.from("advertising_payments").select("id,status").eq("request_id",requestId).eq("status","success").order("paid_at",{ascending:false}).limit(1).maybeSingle();
    if(paymentError)throw paymentError;
    if(!payment)throw new Error("Successful advertising payment record not found.");
    const {data:existingCampaign,error:existingCampaignError}=await sb.from("advertising_campaigns").select("id").eq("advertising_request_id",requestId).limit(1).maybeSingle();
    if(existingCampaignError)throw existingCampaignError;
    if(existingCampaign)throw new Error("A campaign has already been created for this paid advertising request.");
    const businessName=String(d.business_name||request.business_name||"").trim();
    const advertiserEmail=String(d.advertiser_email||request.email||"").trim().toLowerCase();
    if(businessName!==String(request.business_name||"").trim()||advertiserEmail!==String(request.email||"").trim().toLowerCase())throw new Error("Business name or advertiser email does not match the paid request.");
    const start=new Date(d.starts_at),end=new Date(d.ends_at);
    if(!(start<end))throw new Error("Campaign end must be after campaign start.");
    if(submit){submit.disabled=true;submit.textContent="Publishing…";}
    let imageUrl=String(d.image_url||"").trim()||null;
    if(imageFile){
      if(submit)submit.textContent="Uploading image…";
      imageUrl=await uploadAdvertisingImage(imageFile);
    }
    const {data,error}=await sb.from("advertising_campaigns").insert({
      business_name:businessName,
      headline:String(d.headline||"").trim(),
      description:String(d.description||"").trim()||null,
      image_url:imageUrl,
      target_url:String(d.target_url||"").trim()||null,
      advertiser_email:advertiserEmail,
      placement:String(d.placement||"homepage"),
      starts_at:start.toISOString(),
      ends_at:end.toISOString(),
      status:"approved",
      created_by:authUser.id,
      advertising_request_id:requestId,
      advertising_payment_id:payment.id
    }).select("id").single();
    if(error)throw error;
    await syncAdvertising();render();toast("Paid advertising campaign created. Campaign ID: "+(data?.id||"")+" — give this ID to the advertiser for campaign reporting.");
  }catch(err){toast(err.message||"Campaign could not be created.",true)}
  finally{
    if(submit){submit.disabled=false;submit.textContent="Publish advert";}
  }
}
async function copyAdvertisingCampaignId(id,button){
  const value=String(id||"").trim();
  if(!value)return;
  try{
    if(navigator.clipboard&&window.isSecureContext){
      await navigator.clipboard.writeText(value);
    }else{
      const area=document.createElement("textarea");
      area.value=value;area.style.position="fixed";area.style.opacity="0";
      document.body.appendChild(area);area.focus();area.select();
      document.execCommand("copy");area.remove();
    }
    if(button){const old=button.textContent;button.textContent="Copied ✓";setTimeout(()=>{button.textContent=old},1600)}
    toast("Campaign ID copied.");
  }catch(e){toast("Could not copy the Campaign ID. Please select it manually.",true)}
}
function revenueDashboard(){
  if(!user()||!['Admin','Moderator'].includes(user().role))return '<div class="empty-state"><h3>Access denied</h3></div>';
  const payments=state.payments||[];
  const successful=payments.filter(p=>String(p.status||'').toLowerCase()==='success');
  const groups={};
  successful.forEach(p=>{
    const service=String(p.service||'Marketplace').toLowerCase();
    const label=service==='featured'?'Featured listings':service==='listing'?'Listing payments':service==='verification'?'Seller verification':service==='pro'?'Professional seller':service==='verified_pro'?'Verified Professional Seller':service==='lifetime_listing'?'Lifetime Listing':service==='advertising'?'Advertising':(p.service||'Other');
    groups[label]=(groups[label]||0)+((Number(p.amount)||0)/100);
  });
  const adSuccess=(state.advertisingRequests||[]).filter(r=>String(r.payment_status||'').toLowerCase()==='success');
  const adDirect=adSuccess.reduce((sum,r)=>sum+(Number(r.approved_amount)||0),0);
  if(adDirect&&!groups['Advertising'])groups['Advertising']=adDirect;
  const totalMarketplace=Object.values(groups).reduce((a,b)=>a+b,0);
  const monthStart=new Date();monthStart.setDate(1);monthStart.setHours(0,0,0,0);
  const monthPayments=successful.filter(p=>new Date(p.paid_at||p.created_at||0)>=monthStart).reduce((s,p)=>s+(Number(p.amount)||0)/100,0);
  const featured=successful.filter(p=>String(p.service||'').toLowerCase()==='featured').reduce((s,p)=>s+(Number(p.amount)||0)/100,0);
  const listing=successful.filter(p=>String(p.service||'').toLowerCase()==='listing').reduce((s,p)=>s+(Number(p.amount)||0)/100,0);
  const pro=successful.filter(p=>['pro','verified_pro'].includes(String(p.service||'').toLowerCase())).reduce((s,p)=>s+(Number(p.amount)||0)/100,0);
  const adTable=Object.entries(groups).sort((a,b)=>b[1]-a[1]).map(([k,v])=>'<tr><td><b>'+esc(k)+'</b></td><td>'+money(v,'NGN')+'</td><td>'+successful.filter(p=>(String(p.service||'Marketplace')||'Marketplace').toLowerCase()===(k==='Featured listings'?'featured':k==='Listing payments'?'listing':k==='Seller verification'?'verification':k==='Professional seller'?'pro':k==='Verified Professional Seller'?'verified_pro':k.toLowerCase())).length+'</td></tr>').join('');
  return '<div class="panel-heading"><div><span class="eyebrow">Business finance</span><h2>HarvestHome Revenue Dashboard</h2></div><span class="result-count">Admin / Moderator</span></div>'+
    '<div class="dashboard-callout"><b>Private revenue overview</b><p>This dashboard summarizes successful HarvestHome payments already recorded by the existing payment system. It does not change Paystack, advertising or listing-payment logic.</p></div>'+
    '<div class="stat-grid"><div class="stat"><span>Total recorded revenue</span><strong>'+money(totalMarketplace,'NGN')+'</strong></div><div class="stat"><span>This month</span><strong>'+money(monthPayments,'NGN')+'</strong></div><div class="stat"><span>Featured listings</span><strong>'+money(featured,'NGN')+'</strong></div><div class="stat"><span>Listing payments</span><strong>'+money(listing,'NGN')+'</strong></div><div class="stat"><span>Seller services</span><strong>'+money(pro,'NGN')+'</strong></div><div class="stat"><span>Successful payments</span><strong>'+successful.length+'</strong></div></div>'+
    '<div class="panel-heading" style="margin-top:24px"><div><span class="eyebrow">Revenue by source</span><h3>Where HarvestHome is earning</h3></div></div>'+
    '<div class="table-wrap"><table><thead><tr><th>Revenue source</th><th>Amount</th><th>Successful transactions</th></tr></thead><tbody>'+(adTable||'<tr><td colspan="3">No successful revenue recorded yet.</td></tr>')+'</tbody></table></div>'+
    '<div class="dashboard-callout"><b>Advertising performance</b><p>Campaign reporting remains available below in Moderation. AdSense revenue is intentionally not estimated here while Google reviews the site; once approved and earning, Google’s own AdSense reports should be used for finalized AdSense earnings.</p></div>';
}
function adminPanel(){
  if(!user()||!['Admin','Moderator'].includes(user().role))return '<div class="empty-state"><h3>Access denied</h3></div>';
  let ls=json(KEYS.sellerListings,[]),allPs=state.payments||[],f=state.transactionFilterAdmin,ps=filterTransactions(allPs,f);
  const adReport=state.advertisingReport||[],adImpressions=adReport.reduce((sum,c)=>sum+Number(c.impressions||0),0),adClicks=adReport.reduce((sum,c)=>sum+Number(c.clicks||0),0),adCtr=adImpressions?(adClicks/adImpressions)*100:0;
  const pendingVerification=state.verificationRequests.filter(r=>r.status==='pending').length;
  const pendingAds=state.advertisingRequests.filter(r=>r.status==='pending').length;
  const successfulPayments=allPs.filter(p=>String(p.status||'').toLowerCase()==='success').length;
  const pendingPayments=allPs.filter(p=>['initialized','pending','processing'].includes(String(p.status||'initialized').toLowerCase())).length;
  const failedPayments=allPs.filter(p=>String(p.status||'').toLowerCase()==='failed').length;
  const reversedPayments=allPs.filter(p=>String(p.status||'').toLowerCase()==='reversed').length;
  const lastPaymentSync=state.paymentsLastSyncedAt?new Date(state.paymentsLastSyncedAt).toLocaleString():'Not synced yet';
  const documentQueue=(state.complianceDocuments||[]).filter(d=>d.review_status==='pending'||d.review_status==='needs_more_info');
  const fraudQueue=state.fraudReports||[];
  const compliancePanel='<div class="panel-heading"><div><span class="eyebrow">Trust & safety</span><h3>Seller documents & fraud reports</h3></div><span class="result-count">'+documentQueue.length+' documents · '+fraudQueue.length+' reports</span></div>'+
   '<div class="dashboard-callout"><b>Private evidence review</b><p>Open document previews only for the purpose of reviewing the associated listing. Approval means the submitted evidence passed HarvestHome review; it is not a government title search or guarantee of legal ownership. SCUML and CAC must only be requested where applicable.</p></div>'+
   (documentQueue.length?'<div class="table-wrap"><table><thead><tr><th>Listing / seller</th><th>Document</th><th>Submitted</th><th>Review</th></tr></thead><tbody>'+documentQueue.map(d=>'<tr><td><b>'+esc(d.listing?.title||'Listing')+'</b><small>'+esc(d.listing?.category||'')+' · '+esc(d.seller_id)+'</small></td><td>'+esc(d.document_type)+(d.registration_reference?'<small>Ref: '+esc(d.registration_reference)+'</small>':'')+'<small>'+esc(d.original_file_name||'Supporting file')+'</small></td><td>'+new Date(d.created_at).toLocaleString()+'</td><td><button class="outline-btn" data-compliance-doc-view="'+esc(d.id)+'">Secure preview</button> <button class="outline-btn" data-compliance-review="approved:'+esc(d.id)+'">Approve</button> <button class="outline-btn" data-compliance-review="needs_more_info:'+esc(d.id)+'">Request info</button> <button class="danger-text" data-compliance-review="rejected:'+esc(d.id)+'">Reject</button></td></tr>').join('')+'</tbody></table></div>':'<div class="empty-state compact"><h3>No documents awaiting review</h3><p>New submissions will appear here.</p></div>')+
   (fraudQueue.length?'<div class="panel-heading"><div><span class="eyebrow">Buyer safety</span><h3>Open listing reports</h3></div></div><div class="table-wrap"><table><thead><tr><th>Listing</th><th>Reason / details</th><th>Submitted</th><th>Action</th></tr></thead><tbody>'+fraudQueue.map(r=>'<tr><td><b>'+esc(r.listing?.title||'Listing')+'</b><small>'+esc(r.listing_id)+'</small></td><td>'+esc(r.reason)+'<small>'+esc(r.details||'No additional details')+'</small></td><td>'+new Date(r.created_at).toLocaleString()+'</td><td><button class="outline-btn" data-fraud-review="investigating:'+esc(r.id)+'">Investigating</button> <button class="outline-btn" data-fraud-review="actioned:'+esc(r.id)+'">Actioned</button> <button class="outline-btn" data-fraud-review="dismissed:'+esc(r.id)+'">Dismiss</button></td></tr>').join('')+'</tbody></table></div>':'<div class="empty-state compact"><h3>No open fraud reports</h3><p>Buyer reports will appear here for review.</p></div>');

  return '<div class="panel-heading"><div><span class="eyebrow">Admin workspace</span><h2>Moderation & Payments</h2></div><span class="result-count">'+ls.length+' seller listings · '+allPs.length+' payments</span></div>'+
  ((user().role==='Admin'||(user().role==='Moderator'&&state.newsroomAccess))?'<section class="dashboard-callout" aria-label="Newsroom administration"><b>📰 News & Insights administration</b><p>'+(user().role==='Admin'?'Manage newsroom articles and control newsroom staff from your private HarvestHome admin dashboard.':'Your newsroom moderator access is active. Open the News Admin workspace to prepare and manage stories.')+'</p><div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:12px"><a class="primary-btn" href="/news-admin.html">Open News Admin</a>'+(user().role==='Admin'?'<a class="ghost-btn" href="/news-staff-admin.html">Manage Newsroom Staff</a><a class="ghost-btn" href="/newsletter-admin.html">📧 Newsletter Manager</a>':'')+'</div></section>':'')+
  '<section class="hh-admin-overview" aria-label="Workspace overview">'+
  '<article class="hh-admin-stat"><span class="hh-admin-stat-icon">🏡</span><div><span class="hh-admin-stat-label">Seller listings</span><strong>'+ls.length+'</strong><small>Listings in the moderation view</small></div></article>'+
  '<article class="hh-admin-stat"><span class="hh-admin-stat-icon">💳</span><div><span class="hh-admin-stat-label">Payments</span><strong>'+allPs.length+'</strong><small>'+successfulPayments+' marked successful</small></div></article>'+
  '<article class="hh-admin-stat"><span class="hh-admin-stat-icon">🛡️</span><div><span class="hh-admin-stat-label">Verification pending</span><strong>'+pendingVerification+'</strong><small>Seller trust requests awaiting review</small></div></article>'+
  '<article class="hh-admin-stat"><span class="hh-admin-stat-icon">📢</span><div><span class="hh-admin-stat-label">Ad requests pending</span><strong>'+pendingAds+'</strong><small>Business requests awaiting review</small></div></article>'+
  '</section>'+
  '<section class="hh-admin-performance" aria-label="Advertising performance overview"><div><span class="eyebrow">Campaign overview</span><h3>Advertising performance</h3><p>Snapshot of campaign reporting. Full campaign records and payment history remain below.</p></div><div class="hh-admin-metrics"><div><span>Campaigns</span><strong>'+adReport.length+'</strong></div><div><span>Impressions</span><strong>'+adImpressions.toLocaleString()+'</strong></div><div><span>Clicks</span><strong>'+adClicks.toLocaleString()+'</strong></div><div><span>Overall CTR</span><strong>'+adCtr.toFixed(2)+'%</strong></div></div></section>'+
  compliancePanel+
  '<div class="panel-heading"><div><span class="eyebrow">Listing moderation</span><h3>Seller listings</h3></div></div>'+
  '<div class="dashboard-callout"><b>Featured and Lifetime listing reviews</b><p>Featured promotions show their start time and expiry. Lifetime Listings have no recurring renewal fee and receive an annual policy review. Admins and Moderators can remove unsuitable listings; removal reasons are recorded and sent to the seller.</p></div>'+
  '<div class="dashboard-callout"><b>Marketplace listing quality check</b><p>Non-blocking reminders help staff spot listings that may be hard for buyers to evaluate. Check clear titles, useful descriptions, genuine cover photos and correct categories. These checks do not reject, edit, hide or change seller listings automatically. Ask the seller to improve the listing where appropriate.</p><div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:8px"><span class="status-pill pending">' + ls.filter(l=>String(l.title||"").trim().length<12).length + ' short titles</span><span class="status-pill pending">' + ls.filter(l=>String(l.description||"").trim().length<120).length + ' short descriptions</span><span class="status-pill pending">' + ls.filter(l=>!l.cover_url&&!(Array.isArray(l.images)&&l.images.length)).length + ' missing photos</span></div></div>'+
  '<div class="table-wrap"><table><thead><tr><th>Listing</th><th>Seller</th><th>Contact phone</th><th>Status</th><th>Lifetime review</th><th>Featured promotion</th><th>Action</th></tr></thead><tbody>'+(ls.length?ls.map(l=>{const featured=state.featuredListings.find(x=>String(x.listing_id)===String(l.id)&&new Date(x.ends_at)>new Date());const qualityFlags=[];if(String(l.title||'').trim().length<12)qualityFlags.push('Short title');if(String(l.description||'').trim().length<120)qualityFlags.push('Short description');if(!l.cover_url&&!(Array.isArray(l.images)&&l.images.length))qualityFlags.push('No cover photo');const qualityNote=qualityFlags.length?'<small style="display:block;margin-top:5px;color:#9a5b13;font-weight:700">Quality check: '+qualityFlags.map(esc).join(' · ')+'</small>':'<small style="display:block;margin-top:5px;color:#247044">Basic listing checks passed</small>';const lifetimePlan=String(l.publication_plan||'').toLowerCase()==='lifetime';const reviewDue=l.lifetime_review_due_at?new Date(l.lifetime_review_due_at):null;const lifetimeReview=lifetimePlan?(reviewDue?'Next review: '+esc(reviewDue.toLocaleDateString('en-NG')):'Review date not set'):'—';const keepAction=lifetimePlan&&(!reviewDue||reviewDue<=new Date())?'<button class="ghost-btn" data-mod="keep:'+esc(l.id)+'">Keep for another year</button>':'';const featureTiming=featured?(()=>{const start=new Date(featured.starts_at),end=new Date(featured.ends_at),remaining=Math.max(0,end.getTime()-Date.now()),days=Math.floor(remaining/86400000),hours=Math.floor((remaining%86400000)/3600000),minutes=Math.floor((remaining%3600000)/60000);const left=days>0?days+'d '+hours+'h left':hours>0?hours+'h '+minutes+'m left':minutes+'m left';const fmt=d=>d.toLocaleString('en-NG',{timeZone:'Africa/Lagos',day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true})+' WAT';return '<span class="status-pill approved">⭐ Active</span><small>Started: '+esc(fmt(start))+'</small><small>Ends: '+esc(fmt(end))+'</small><small><b>'+esc(left)+'</b></small>'})():'<span class="status-pill pending">Not featured</span><small>No active promotion</small>';return '<tr><td><b>'+esc(l.title)+'</b><small>'+esc(l.country)+' · '+esc(l.location)+'</small>'+qualityNote+'</td><td>'+esc(l.seller||l.ownerEmail||'')+'</td><td>'+(l.contact_phone?'<span data-admin-phone-value="'+esc(l.id)+'" hidden>'+esc(l.contact_phone)+'</span><button type="button" class="ghost-btn" data-admin-phone-toggle="'+esc(l.id)+'">View</button>':'<small>Not provided</small>')+'</td><td><span class="status-pill '+slug(l.status||'approved')+'">'+esc(l.status||'approved')+'</span></td><td>'+lifetimeReview+'</td><td>'+featureTiming+'</td><td><button class="ghost-btn" data-mod="approve:'+esc(l.id)+'">Approve</button> <button class="ghost-btn" data-mod="reject:'+esc(l.id)+'">Reject</button> <button class="danger-text" data-mod="delete:'+esc(l.id)+'">Remove</button> '+keepAction+' '+(featured?'<button class="ghost-btn" data-feature="'+esc(l.id)+'">Remove feature</button>':'<span class="status-pill pending">Paystack payment required</span>')+'</td></tr>'}).join(''):'<tr><td colspan="7">No seller listings to moderate.</td></tr>')+'</tbody></table></div>'+
  '<div class="panel-heading"><div><span class="eyebrow">Moderation audit</span><h3>Listing moderation history</h3></div><span class="result-count">'+(state.listingModerationLogs||[]).length+' recent actions</span></div><div class="table-wrap"><table><thead><tr><th>Listing</th><th>Action</th><th>Reason</th><th>Staff role</th><th>Date</th><th>Recovery</th></tr></thead><tbody>'+((()=>{const logs=state.listingModerationLogs||[];const latest=logs.filter((x,i)=>logs.findIndex(y=>String(y.listing_id)===String(x.listing_id))===i);return latest.length?latest.map(x=>'<tr><td><b>'+esc(x.listing_title||'Listing')+'</b></td><td>'+esc(x.action||'—')+'</td><td>'+esc(x.reason||'—')+'</td><td>'+esc(x.actor_role||'Staff')+'</td><td>'+new Date(x.created_at).toLocaleString('en-NG')+'</td><td>'+(x.action==='removed'?'<button class="ghost-btn" data-mod="restore:'+esc(x.listing_id)+'">Restore</button>':'—')+'</td></tr>').join(''):'<tr><td colspan="6">No listing moderation actions have been recorded yet.</td></tr>'})())+'</tbody></table></div>'+'<div class="panel-heading"><div><span class="eyebrow">Automatic reward review</span><h3>Seller reward qualification</h3></div><span class="result-count">'+state.rewardAdmin.length+' sellers tracked</span></div><div class="table-wrap"><table><thead><tr><th>Seller</th><th>Total points</th><th>Participation</th><th>Unique buyers</th><th>Buyer points</th><th>Recommendations</th><th>Status</th></tr></thead><tbody>'+(state.rewardAdmin.length?state.rewardAdmin.map(r=>'<tr><td><b>'+esc(r.full_name||r.email||'Seller')+'</b><small>'+esc(r.email||'')+'</small></td><td><b>'+Number(r.points||0)+'</b></td><td>'+Number(r.participation_points||0)+'</td><td>'+Number(r.buyer_count||0)+'</td><td>'+Number(r.buyer_referral_points||0)+'</td><td>'+Number(r.recommendation_count||0)+'</td><td><span class="status-pill '+(r.reward_status==="Qualified"?"approved":"pending")+'">'+esc(r.reward_tier||"Standard")+' · '+esc(r.reward_status||"Building")+'</span></td></tr>').join(''):'<tr><td colspan="7">No reward records yet.</td></tr>')+'</tbody></table></div>'+
  '<div class="panel-heading"><div><span class="eyebrow">Professional Seller</span><h3>Verified Professional Seller payments</h3></div><span class="result-count">'+allPs.filter(p=>String(p.service||'')==='verified_pro'&&String(p.status||'').toLowerCase()==='success').length+' paid</span></div>'+
  '<div class="table-wrap"><table><thead><tr><th>Seller</th><th>Payment date</th><th>Transaction</th><th>Amount</th><th>Status</th></tr></thead><tbody>'+
  ((()=>{const rows=allPs.filter(p=>String(p.service||'')==='verified_pro'&&String(p.status||'').toLowerCase()==='success');return rows.length?rows.map(p=>{const active=state.professionalSellers.some(x=>String(x.user_id)===String(p.user_id)&&String(x.payment_id)===String(p.id)&&x.status==='active'&&new Date(x.ends_at)>=new Date("9999-01-01T00:00:00Z"));return '<tr><td><b>'+esc(p.profiles?.full_name||p.user_id||'Seller')+'</b></td><td>'+(p.created_at?new Date(p.created_at).toLocaleString():'—')+'</td><td><code>'+esc(p.reference||'—')+'</code></td><td>'+money((Number(p.amount)||0)/100,p.currency||'NGN')+'</td><td><span class="status-pill approved">'+(active?'Active permanently':'Payment received')+'</span></td></tr>'}).join(''):'<tr><td colspan="5">No successful Verified Professional Seller payments yet.</td></tr>'})())+
  '</tbody></table></div>'+
  '<div class="dashboard-callout"><b>Verified Professional Seller is an account-level service</b><p>A successful Paystack payment activates the permanent status through the existing payment-success flow. It does not create a Seller Verification request, so it is shown here separately for moderator visibility and reconciliation.</p></div>'+
  '<div class="panel-heading"><div><span class="eyebrow">Seller trust</span><h3>Seller Verification requests</h3></div><span class="result-count">'+state.verificationRequests.filter(r=>r.status==='pending').length+' pending</span></div>'+
  '<div class="table-wrap"><table><thead><tr><th>Seller</th><th>Submitted</th><th>Payment</th><th>Status</th><th>Action</th></tr></thead><tbody>'+
  (state.verificationRequests.length?state.verificationRequests.map(r=>'<tr><td><b>'+esc(r.profiles?.full_name||r.user_id||'Seller')+'</b></td><td>'+new Date(r.submitted_at).toLocaleString()+'</td><td><code>'+esc(r.payment_id||'—')+'</code></td><td><span class="status-pill '+slug(r.status)+'">'+esc(r.status)+'</span></td><td>'+(r.status==='pending'?'<button class="ghost-btn" data-verify-review="approve:'+esc(r.id)+'">✓ Approve</button> <button class="danger-text" data-verify-review="reject:'+esc(r.id)+'">Reject</button>':'Reviewed')+'</td></tr>').join(''):'<tr><td colspan="5">No Seller Verification requests yet.</td></tr>')+
  '</tbody></table></div>'+
  '<div class="dashboard-callout"><b>Verification reminder</b><p>Approval adds the Verified Seller badge to the seller profile. Verification does not guarantee ownership, title, value or the outcome of a buyer-seller transaction.</p></div>'+
  '<div class="panel-heading"><div><span class="eyebrow">Business advertising</span><h3>Advertising requests</h3></div><span class="result-count">'+state.advertisingRequests.filter(r=>r.status==="pending").length+' pending</span></div>'+
  '<div class="dashboard-callout"><b>Paid advertising workflow</b><p>Approve the request and set the agreed amount first. The advertiser then pays through Paystack. Only requests with a verified successful advertising payment can be published as campaigns.</p></div>'+
  '<div class="table-wrap"><table><thead><tr><th>Request ID</th><th>Business</th><th>Package</th><th>Amount</th><th>Payment</th><th>Status</th><th>Action</th></tr></thead><tbody>'+
  (state.advertisingRequests.length?state.advertisingRequests.map(r=>'<tr><td><code>'+esc(r.id)+'</code></td><td><b>'+esc(r.business_name)+'</b><small>'+esc(r.email)+'</small></td><td>'+esc(r.package)+'</td><td>'+(r.approved_amount?'₦'+Number(r.approved_amount).toLocaleString():'—')+'</td><td><span class="status-pill '+slug(r.payment_status||"unpaid")+'">'+esc(r.payment_status||"unpaid")+'</span></td><td><span class="status-pill '+slug(r.status)+'">'+esc(r.status)+'</span></td><td>'+(r.status==="pending"?'<button class="ghost-btn" data-ad-request="approved:'+esc(r.id)+'">Approve & Set Amount</button> <button class="danger-text" data-ad-request="rejected:'+esc(r.id)+'">Reject</button>':r.status==="approved"&&r.payment_status==="success"?"Paid & ready":r.status==="approved"?"Waiting for payment":"Reviewed")+'</td></tr>').join(''):'<tr><td colspan="7">No advertising requests yet.</td></tr>')+
  '</tbody></table></div>'+
  '<div class="panel-heading"><div><span class="eyebrow">Campaign publishing</span><h3>Publish an approved advert</h3></div></div>'+
  '<form id="advertisingCampaignForm" class="form-grid dashboard-callout">'+
  '<label>Paid advertising request ID<input name="advertising_request_id" required maxlength="80" placeholder="Paste the approved request ID"><small class="demo-note">The request must show Payment = success before publishing.</small></label>'+
  '<label>Business name<input name="business_name" required maxlength="150"></label><label>Advertiser email<input name="advertiser_email" type="email" required maxlength="200" placeholder="business@example.com"><small class="demo-note">This email must match the paid advertising request.</small></label><label>Headline<input name="headline" required maxlength="180"></label>'+
  '<label>Image URL<input name="image_url" type="url" placeholder="https://..."><small class="demo-note">Keep this option for companies that already have a hosted image or logo.</small></label><label>Upload company image (optional)<input name="image_file" type="file" accept="image/*"><small class="demo-note">Or upload an image directly from your device. Maximum 5 MB.</small></label><label>Target URL<input name="target_url" type="url" placeholder="https://..."></label>'+
  '<label>Placement<select name="placement"><option value="homepage">Marketplace homepage</option><option value="marketplace">Marketplace</option><option value="category">Category</option><option value="news_homepage">News &amp; Insights homepage</option><option value="news_article">News article pages</option></select><small class="demo-note">Choose where this paid campaign should appear. News placements are labelled Sponsored or Advertisement.</small></label>'+
  '<label>Start<input name="starts_at" type="datetime-local" required></label><label>End<input name="ends_at" type="datetime-local" required></label>'+
  '<label class="span-2">Description<textarea name="description" rows="3" maxlength="1000"></textarea></label>'+
  '<button class="primary-btn span-2" type="submit">Publish advert</button></form>'+
  '<div class="dashboard-callout" style="margin-bottom:12px"><b>Advertising performance summary</b><p style="margin:8px 0 0">Campaigns: <b>'+adReport.length+'</b> · Total impressions: <b>'+adImpressions+'</b> · Total clicks: <b>'+adClicks+'</b> · Overall CTR: <b>'+adCtr.toFixed(2)+'%</b></p><small class="demo-note">CTR = clicks ÷ impressions. Scheduled and expired campaigns remain visible here for reporting; marketplace display still shows only currently active approved campaigns.</small></div>'+'<div class="table-wrap"><table><thead><tr><th>Campaign ID</th><th>Business</th><th>Headline</th><th>Placement</th><th>Start</th><th>End</th><th>Impressions</th><th>Clicks</th><th>CTR</th><th>Status</th></tr></thead><tbody>'+
  (state.advertisingReport.length?state.advertisingReport.map(c=>'<tr><td><code title="'+esc(c.id)+'">'+esc(c.id)+'</code><br><button type="button" class="ghost-btn" data-ad-copy-id="'+esc(c.id)+'">Copy ID</button></td><td><b>'+esc(c.business_name)+'</b></td><td>'+esc(c.headline)+'</td><td>'+esc(c.placement)+'</td><td>'+new Date(c.starts_at).toLocaleString()+'</td><td>'+new Date(c.ends_at).toLocaleString()+'</td><td>'+Number(c.impressions||0)+'</td><td>'+Number(c.clicks||0)+'</td><td>'+Number(c.ctr||0).toFixed(2)+'%</td><td><span class="status-pill '+(c.campaignStatus==="Live"?"approved":c.campaignStatus==="Scheduled"?"pending":"rejected")+'">'+esc(c.campaignStatus)+'</span></td></tr>').join(''):'<tr><td colspan="10">No advertising campaigns yet.</td></tr>')+  '</tbody></table></div>'+
  '<div class="panel-heading"><div><span class="eyebrow">Payment monitoring</span><h3>Transaction history</h3><small>Last refreshed: '+esc(lastPaymentSync)+' · '+allPs.length+' records loaded</small></div><button type="button" class="outline-btn" data-refresh-payments '+(state.paymentsLoading?'disabled':'')+'>'+(state.paymentsLoading?'Refreshing…':'↻ Refresh payments')+'</button></div>'+
  (state.paymentsSyncError?'<div class="dashboard-callout" role="alert" style="border-left:4px solid #b42318;background:#fff5f5"><b>⚠️ Payment history could not be refreshed</b><p>'+esc(state.paymentsSyncError)+'</p><p>The table below may show the last successfully loaded snapshot. Please refresh again before making a payment decision.</p></div>':'')+
  '<section class="hh-admin-overview" aria-label="Payment status summary">'+
  '<article class="hh-admin-stat"><span class="hh-admin-stat-icon">💳</span><div><span class="hh-admin-stat-label">All payment records</span><strong>'+allPs.length+'</strong><small>Complete history loaded</small></div></article>'+
  '<article class="hh-admin-stat"><span class="hh-admin-stat-icon">✅</span><div><span class="hh-admin-stat-label">Successful</span><strong>'+successfulPayments+'</strong><small>Recorded as success</small></div></article>'+
  '<article class="hh-admin-stat"><span class="hh-admin-stat-icon">⏳</span><div><span class="hh-admin-stat-label">Pending / initialized</span><strong>'+pendingPayments+'</strong><small>Not yet confirmed as paid</small></div></article>'+
  '<article class="hh-admin-stat"><span class="hh-admin-stat-icon">⚠️</span><div><span class="hh-admin-stat-label">Failed / reversed</span><strong>'+(failedPayments+reversedPayments)+'</strong><small>'+failedPayments+' failed · '+reversedPayments+' reversed</small></div></article>'+
  '</section>'+
  '<div class="dashboard-callout"><b>Payment reconciliation</b><p>Filter by date, status or search. Pending/initialized records are not proof of payment. Always confirm the transaction status before activating a paid service. Clear filters only resets your current view; payment records remain safely stored.</p></div>'+
  transactionFilters(f,"admin")+
  '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Payer</th><th>Transaction</th><th>Listing</th><th>Service</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>'+(ps.length?ps.map(p=>{const sellerListings=ls.filter(l=>String(l.seller_id||'')===String(p.seller_id||p.user_id||'')&&l.status!=='deleted');const canLink=p.status==='success'&&!p.listing_id&&sellerListings.length;const opts=sellerListings.map(l=>'<option value="'+esc(l.id)+'">'+esc(l.title)+' — '+esc(l.location||l.country||'')+'</option>').join('');return '<tr><td>'+(p.created_at?new Date(p.created_at).toLocaleString():'—')+'</td><td><b>'+esc(p.profiles?.full_name||p.user_id||'Customer')+'</b></td><td><code>'+esc(p.reference||'—')+'</code></td><td><b>'+esc(p.listings?.title||'No listing linked')+'</b></td><td>'+esc(paymentServiceInfo(p).label)+'</td><td>'+money((Number(p.amount)||0)/100,p.currency||'NGN')+'</td><td><span class="status-pill '+slug(p.status||'initialized')+'">'+esc(p.status||'initialized')+'</span></td><td>'+(canLink?'<select data-link-select="'+esc(p.id)+'"><option value="">Select exact listing</option>'+opts+'</select><button class="ghost-btn" data-link-payment="'+esc(p.id)+'">Link payment</button>':'—')+'</td></tr>'}).join(''):'<tr><td colspan="8">No matching payments.</td></tr>')+'</tbody></table></div>'+
  '<div class="dashboard-callout"><b>Payment records are protected</b><p>Filtering does not delete Paystack records. Successful unlinked payments can still be matched to the seller&apos;s exact listing.</p></div>';
}
function professionalStatus(){
  if(!authUser)return {active:false,expiresAt:null,verified:false};
  const paid=(state.payments||[]).filter(p=>
    String(p.user_id||"")===String(authUser.id)&&
    String(p.status||"").toLowerCase()==="success"
  );
  // The permanent service is identified by its own successful payment.
  // It must never be inferred from an ordinary 30-day Professional Seller
  // subscription.
  const verified=paid.some(p=>p.service==="verified_pro");
  const proRows=paid.filter(p=>p.service==="pro");
  let latest=null;
  proRows.forEach(p=>{
    const d=new Date(p.paid_at||p.created_at||0);
    if(!isNaN(d)&&(!latest||d>latest))latest=d;
  });
  const expires=latest?new Date(latest.getTime()+30*24*60*60*1000):null;
  return {
    active:!!expires&&expires.getTime()>Date.now(),
    expiresAt:expires,
    verified
  };
}
function dashboard(){let u=user(),pro=professionalStatus();if(!u){state.view="marketplace";return marketplace()}let favs=json(KEYS.favourites,{})[u.email]||[], mine=json(KEYS.sellerListings,[]).filter(x=>authUser&&String(x.seller_id)===String(authUser.id)), enq=json(KEYS.enquiries,[]).filter(x=>x.buyerEmail===u.email), notifications=authUser?notificationFeed(mine):[], unread=notifications.filter(n=>!n.is_read).length;return `${header()}<section class="dashboard-hero"><div class="container"><div class="dashboard-mobile-toolbar"><button class="dashboard-menu-trigger" type="button" data-dashboard-menu="open" aria-label="Open dashboard menu" aria-controls="dashboardNavigation" aria-expanded="false">☰ <span>Menu</span></button><button class="back-btn" data-a="home">← Marketplace</button></div><span class="eyebrow">My account</span><h1>Welcome, ${esc(u.name.split(" ")[0])}.</h1><p>Manage your favourites, enquiries and seller listings across your selected market.</p><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px"><button type="button" class="primary-btn" data-a="newListing">＋ Create listing</button><button type="button" class="outline-btn" data-tab="listings">My listings &amp; renewals</button></div>${pro.verified?`<div class="dashboard-callout"><b>🏆 Verified Professional Seller</b><p>Your Verified Professional Seller status is active permanently on HarvestHome.</p></div>`:""}${pro.active?`<div class="dashboard-callout"><b>⭐ Professional Seller active</b><p>Your Professional Seller access is active until ${pro.expiresAt.toLocaleDateString()}.</p></div>`:""}</div></section><section class="dashboard-section"><div class="container dashboard-layout"><button class="dashboard-nav-backdrop" type="button" data-dashboard-menu="close" aria-label="Close dashboard menu"></button><aside class="dashboard-nav" id="dashboardNavigation" aria-label="Account navigation"><button class="${state.dashboardTab==="overview"?"active":""}" data-tab="overview">Overview</button><button class="${state.dashboardTab==="profile"?"active":""}" data-tab="profile">Profile</button><button class="${state.dashboardTab==="favourites"?"active":""}" data-tab="favourites">Favourites (${favs.length})</button><button class="${state.dashboardTab==="listings"?"active":""}" data-tab="listings">My listings (${mine.length})</button><button class="${state.dashboardTab==="listingPerformance"?"active":""}" data-tab="listingPerformance">📊 Listing performance</button><button class="${state.dashboardTab==="rewards"?"active":""}" data-tab="rewards">🏆 Rewards</button><button class="${state.dashboardTab==="notifications"?"active":""}" data-tab="notifications">🔔 Notifications${unread?` (${unread})`:``}</button><button class="${state.dashboardTab==="enquiries"?"active":""}" data-tab="enquiries">Enquiries (${enq.length})</button><button class="${state.dashboardTab==="chats"?"active":""}" data-tab="chats">💬 Chats${notifications.filter(n=>!n.is_read&&n.type==="chat_message").length?` (${notifications.filter(n=>!n.is_read&&n.type==="chat_message").length})`:``}</button>${(u.role==="Admin"||u.role==="Moderator")?`<button class="${state.dashboardTab==="moderation"?"active":""}" data-tab="moderation">Moderation</button><button class="${state.dashboardTab==="sellerReviews"?"active":""}" data-tab="sellerReviews">⭐ Seller reviews</button><button class="${state.dashboardTab==="revenue"?"active":""}" data-tab="revenue">💰 Revenue</button><button type="button" data-a="partnershipAdmin">🤝 Partnership Applications</button>`:""}${(u.role==="Admin"||state.newsroomAccess)?`<a class="dashboard-nav-link" href="/news-admin.html" style="display:block;padding:12px 14px;border-radius:10px;text-decoration:none;color:inherit;font-weight:600">📰 News Admin</a>`:""}${u.role==="Admin"?`<a class="dashboard-nav-link" href="/newsletter-admin.html" style="display:block;padding:12px 14px;border-radius:10px;text-decoration:none;color:inherit;font-weight:600">📧 Newsletter Manager</a>`:""}${state.partnerStorefrontAccess&&u.role==="Seller"?`<a class="dashboard-nav-link" href="/partner-dashboard.html" style="display:block;padding:12px 14px;border-radius:10px;text-decoration:none;color:inherit;font-weight:700">🏬 My Partner Storefront</a>`:""}<button class="${state.dashboardTab==="payments"?"active":""}" data-tab="payments">Payments</button><button data-a="logout">Logout</button></aside><div class="dashboard-content">${dashTab(u,favs,mine,enq)}</div></div></section>${footer()}`}
function notificationFeed(mine=[]){
  if(!authUser)return [];
  const dismissed=json(KEYS.notificationDismissals,{})[authUser.id]||[];
   const remote=(json(KEYS.notifications,{})[authUser.id]||[]).filter(n=>!dismissed.includes(String(n.id)));
  const reads=json(KEYS.notificationReads,{})[authUser.id]||{};
  const synthetic=mine.filter(l=>l.status==="approved"||l.status==="rejected"||l.status==="deleted").map(l=>{
    const id="listing-status:"+l.id+":"+l.status+":"+(l.updated_at||"");
    const approved=l.status==="approved", deleted=l.status==="deleted";
    const title=approved?"Listing approved":deleted?"Listing removed":"Listing not approved";
    const message=approved?("Your listing \""+l.title+"\" has been approved and is now visible on HarvestHome."):deleted?("Your listing \""+l.title+"\" was removed by a moderator."):("Your listing \""+l.title+"\" was not approved. Please review the listing details and submit an updated listing if needed.");
    return {id,user_id:authUser.id,type:"listing_review",title,message,listing_id:l.id,is_read:!!reads[id],created_at:l.updated_at||l.created_at||new Date().toISOString(),synthetic:true};
  }).filter(x=>!dismissed.includes(String(x.id))&&!remote.some(r=>r.listing_id===x.listing_id&&r.type===x.type&&r.title===x.title));
  return [...remote,...synthetic].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
}

function profileTab(u){
  const avatar=u.avatar_url||"";
  const pro=professionalStatus();
  const perf=state.sellerPerformance||{};
  const reward=getReward(u.email);
  const trustPoints=(pro.verified?40:pro.active?25:0)+(Number(perf.approved||0)>0?20:0)+(Number(perf.recommendations||0)>0?15:0)+(Number(perf.chats||0)>0?10:0)+(Number(reward.buyers||0)>0?15:0);
  const trustLevel=trustPoints>=70?"Strong trust":trustPoints>=40?"Building trust":"New seller";
  const trustMessage=trustLevel==="Strong trust"?"Your account is showing strong seller activity and buyer engagement.":trustLevel==="Building trust"?"Keep publishing quality listings and responding to buyers to strengthen your seller profile.":"Complete your profile, publish quality listings and engage with buyers to build trust.";
  const statusBlock=(pro.verified?`<div class="dashboard-callout" style="margin-top:16px"><b>🏆 Verified Professional Seller</b><p>Your Verified Professional Seller status is permanent on HarvestHome.</p></div>`:"")+
    (pro.active?`<div class="dashboard-callout" style="margin-top:16px"><b>⭐ Professional Seller</b><p>Your Professional Seller status is active until ${pro.expiresAt.toLocaleDateString()}.</p></div>`:"");
  return `<div class="profile-page"><div class="panel-heading"><div><span class="eyebrow">Account</span><h2>My profile</h2></div></div>
    <div class="profile-card"><div class="profile-avatar-wrap">
    ${avatar?`<img class="profile-avatar" src="${esc(avatar)}" alt="Profile photo">`:`<div class="profile-avatar profile-placeholder">${esc((u.name||u.email||"U").charAt(0).toUpperCase())}</div>`}
    <label class="outline-btn profile-upload">Change photo<input id="profilePhotoInput" type="file" accept="image/*" hidden></label>
    </div><div class="profile-details"><form id="profileForm">
    <label>Full name<input name="full_name" value="${esc(u.name||"")}" required maxlength="100"></label>
    <label>Email<input value="${esc(u.email||"")}" disabled></label>
    <label>Account type<input value="${esc(u.role||"Buyer")}" disabled></label>
    <button class="primary-btn" type="submit">Save profile</button></form>
    ${statusBlock}
    <p class="demo-note">Your profile photo and name are used across your HarvestHome account.</p></div></div>
    <div class="dashboard-callout" style="margin-top:16px"><b>🛡️ Seller trust profile</b><p><strong>${trustLevel}</strong> — ${trustMessage}</p><p>📋 ${Number(perf.approved||0)} approved listings · 💬 ${Number(perf.chats||0)} buyer conversations · ⭐ ${Number(perf.recommendations||0)} recommendations · 🏆 ${Number(reward.points||0)} reward points</p></div></div>`;
}
async function saveProfile(e){
  e.preventDefault();
  if(!sb||!authUser){toast("Please log in again.",true);return}
  const name=String(new FormData(e.target).get("full_name")||"").trim();
  if(name.length<2){toast("Please enter your full name.",true);return}
  try{
    const {error}=await sb.from("profiles").update({full_name:name,updated_at:new Date().toISOString()}).eq("id",authUser.id);
    if(error)throw error;
    await sb.auth.updateUser({data:{full_name:name}});
    await loadProfile();
    render();
    toast("Profile updated successfully.");
  }catch(err){toast(err.message||"Profile could not be updated.",true)}
}

function transactionCutoff(range){const days=range==="7"?7:range==="30"?30:range==="90"?90:0;return days?Date.now()-days*86400000:0}
function paymentServiceInfo(p){
  const service=String(p?.service||"").toLowerCase();
  const map={
    featured:{key:"featured",label:"Featured listing",group:"Listing promotion"},
    listing:{key:"listing",label:"Listing payment",group:"Listing payment"},
    lifetime_listing:{key:"lifetime_listing",label:"Lifetime Listing",group:"Listing publication"},
    verification:{key:"verification",label:"Seller Verification badge",group:"Seller badge"},
    pro:{key:"pro",label:"Professional Seller subscription",group:"Seller services"},
    verified_pro:{key:"verified_pro",label:"Verified Professional Seller badge",group:"Seller badge"},
    advertising:{key:"advertising",label:"Business advertising",group:"Advertising"}
  };
  return map[service]||{key:"other",label:p?.service||"Other / Unclassified",group:"Other"};
}
function filterTransactions(rows,filter){const q=String(filter.search||"").trim().toLowerCase(),cut=transactionCutoff(filter.range);return rows.filter(p=>{const status=String(p.status||"initialized").toLowerCase();if(filter.status!=="all"&&status!==filter.status)return false;if(filter.service&&filter.service!=="all"&&paymentServiceInfo(p).key!==filter.service)return false;if(cut&&new Date(p.created_at||0).getTime()<cut)return false;if(q){const info=paymentServiceInfo(p);const hay=[p.reference,p.service,info.label,info.group,p.listings?.title,p.profiles?.full_name,p.user_id].map(x=>String(x||"").toLowerCase()).join(" ");if(!hay.includes(q))return false}return true})}
function transactionFilters(filter,prefix){return '<div class="filter-bar transaction-filters"><input id="'+prefix+'TransactionSearch" value="'+esc(filter.search||"")+'" placeholder="Search reference, listing or payer"><select id="'+prefix+'TransactionService"><option value="all" '+((filter.service||"all")==="all"?"selected":"")+'>All payment types</option><option value="featured" '+(filter.service==="featured"?"selected":"")+'>Featured listing</option><option value="listing" '+(filter.service==="listing"?"selected":"")+'>Listing payment</option><option value="lifetime_listing" '+(filter.service==="lifetime_listing"?"selected":"")+'>Lifetime Listing</option><option value="verification" '+(filter.service==="verification"?"selected":"")+'>Seller Verification badge</option><option value="pro" '+(filter.service==="pro"?"selected":"")+'>Professional Seller subscription</option><option value="verified_pro" '+(filter.service==="verified_pro"?"selected":"")+'>Verified Professional Seller badge</option><option value="advertising" '+(filter.service==="advertising"?"selected":"")+'>Business advertising</option><option value="other" '+(filter.service==="other"?"selected":"")+'>Other / Unclassified</option></select><select id="'+prefix+'TransactionStatus"><option value="all" '+(filter.status==="all"?"selected":"")+'>All statuses</option><option value="success" '+(filter.status==="success"?"selected":"")+'>Successful</option><option value="initialized" '+(filter.status==="initialized"?"selected":"")+'>Pending</option><option value="failed" '+(filter.status==="failed"?"selected":"")+'>Failed</option><option value="reversed" '+(filter.status==="reversed"?"selected":"")+'>Reversed</option></select><select id="'+prefix+'TransactionRange"><option value="all" '+(filter.range==="all"?"selected":"")+'>All dates</option><option value="7" '+(filter.range==="7"?"selected":"")+'>Last 7 days</option><option value="30" '+(filter.range==="30"?"selected":"")+'>Last 30 days</option><option value="90" '+(filter.range==="90"?"selected":"")+'>Last 90 days</option></select><button class="clear-btn" data-clear-transactions="'+prefix+'">Clear filters</button></div>'}
function paidFeaturesForCurrentUser(){
  if(!authUser)return [];
  const labels={featured:"Featured listing",lifetime_listing:"Lifetime Listing",verification:"Seller verification",pro:"Professional seller",verified_pro:"Verified Professional Seller"};
  const paid=(state.payments||[]).filter(p=>String(p.user_id||"")===String(authUser.id)&&String(p.status||"").toLowerCase()==="success");
  const unique=[];const seen=new Set();
  paid.forEach(p=>{
    const service=String(p.service||"Marketplace");
    const label=labels[service]||service;
    const listingId=p.listing_id||p.listings?.id||null;
    const listingTitle=p.listings?.title||null;
    const key=service+"|"+(listingId||listingTitle||"");
    if(!seen.has(key)){seen.add(key);unique.push({service,label,listingId,listingTitle})}
  });
  return unique;
}
function paidFeatureShareText(feature){
  const listingPart=feature.listingTitle?" — "+feature.listingTitle:"";
  return "I’m using "+feature.label+listingPart+" on HarvestHome 🌿\n\nBuy, sell & lease what matters on HarvestHome.\n\nOpen HarvestHome: ";
}
function openSocialShare(featureIndex){
  const paid=paidFeaturesForCurrentUser(),feature=paid[Number(featureIndex)];
  if(!feature){toast("That paid feature is no longer available to share.",true);return}
  const publicAppUrl=(window.HARVESTHOME_CONFIG&&window.HARVESTHOME_CONFIG.PUBLIC_APP_URL)||"https://harvesthome.ng";
  // For paid listing features, share the exact approved listing page.
  // For seller-wide paid services, keep the public HarvestHome page.
  const url=feature.listingId
    ?new URL("/?listing="+encodeURIComponent(feature.listingId)+"&shared=listing&share_version=3",publicAppUrl.replace(/\/$/,"")+"/").href
    :new URL("/?public=1",publicAppUrl.replace(/\/$/,"")+"/").href;
  const text=paidFeatureShareText(feature)+url;
  const encText=encodeURIComponent(text),encUrl=encodeURIComponent(url);
  const socials=[
    {label:"🟢 WhatsApp",href:"https://wa.me/?text="+encodeURIComponent(text+"\n"+url)},
    {label:"🔵 Facebook",href:"https://www.facebook.com/sharer/sharer.php?u="+encUrl+"&quote="+encText},
    {label:"𝕏 X",href:"https://twitter.com/intent/tweet?text="+encText+"&url="+encUrl},
    {label:"🔷 Telegram",href:"https://t.me/share/url?url="+encUrl+"&text="+encText}
  ];
  const root=$("#modalRoot");
  if(!root)return;
  root.innerHTML='<div class="modal-backdrop"><div class="modal"><button class="modal-close" data-close>×</button><span class="eyebrow">Social sharing</span><h2>Share your paid feature</h2><p><b>'+esc(feature.label)+'</b>'+(feature.listingTitle?" — "+esc(feature.listingTitle):"")+'</p><div class="dashboard-callout"><p style="margin:0">'+esc(text)+'</p></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:14px">'+socials.map(x=>'<a class="outline-btn" target="_blank" rel="noopener noreferrer" href="'+x.href+'" style="text-align:center;text-decoration:none">'+x.label+'</a>').join("")+'<button class="outline-btn" data-copy-paid-share style="text-align:center">📋 Copy</button><button class="primary-btn" data-native-paid-share style="text-align:center">↗ More</button></div><small class="demo-note">Only the paid feature name and public HarvestHome promotion text are shared. Payment references, amounts and private account details are never shared.</small></div></div>';
  $("[data-close]")?.addEventListener("click",close);
  $("[data-copy-paid-share]")?.addEventListener("click",async()=>{
    try{await navigator.clipboard.writeText(text+"\n"+url);toast("Share message copied.");}
    catch{window.prompt("Copy your HarvestHome share message:",text+"\n"+url)}
  });
  $("[data-native-paid-share]")?.addEventListener("click",async()=>{
    try{if(navigator.share){await navigator.share({title:"HarvestHome — "+feature.label,text,url});toast("Paid feature shared.");}else toast("Your browser does not provide the More share option. Use one of the social buttons.",true)}
    catch(e){if(e?.name!=="AbortError")toast("Paid feature could not be shared.",true)}
  });
}
// Share bindings use $ because zero-or-more matching elements are expected.
function shareListing(listingId){
  const l=listings().find(x=>String(x.id)===String(listingId));
  if(!l){toast("This listing is no longer available to share.",true);return}
  if(String(l.status||"approved").toLowerCase()!=="approved"){toast("Only approved listings can be shared.",true);return}
  const baseUrl=(C.PUBLIC_APP_URL||window.location.origin||"").replace(/\/$/,"");
  const url=new URL("/?listing="+encodeURIComponent(l.id)+"&shared=listing&share_version=3",baseUrl||window.location.origin).href;
  const message="🏡 Discover great opportunities on HarvestHome! Whether you're looking to buy, rent, or sell, join our growing community and share opportunities with friends and family. 🧡💚 HarvestHome — Connecting Africa. Growing Together.";
  if(navigator.share){
    navigator.share({title:l.title||"HarvestHome listing",text:message,url}).then(()=>toast("Listing shared.")).catch(e=>{if(e?.name!=="AbortError")toast("Listing could not be shared.",true)});
  }else{
    const shareText=message+"\n\n"+url;
    navigator.clipboard.writeText(shareText).then(()=>toast("Promotional message and listing link copied.")).catch(()=>window.prompt("Copy your HarvestHome share message:",shareText));
  }
}
async function shareListingSocial(listingId){
  const l=await resolveListing(listingId);
  if(!l){toast("This listing is no longer available to share.",true);return}
  if(String(l.status||"").toLowerCase()!=="approved"){toast("Only approved listings can be shared.",true);return}
  const baseUrl=(C.PUBLIC_APP_URL||window.location.origin||"").replace(/\/$/,"");
  const url=new URL("/?listing="+encodeURIComponent(l.id)+"&shared=listing&share_version=3",baseUrl||window.location.origin).href;
  const message="🏡 Discover great opportunities on HarvestHome! Whether you're looking to buy, rent, or sell, join our growing community and share opportunities with friends and family. 🧡💚 HarvestHome — Connecting Africa. Growing Together.";
  const encUrl=encodeURIComponent(url),encMessage=encodeURIComponent(message);
  const socials=[
    {label:"🟢 WhatsApp",href:"https://wa.me/?text="+encodeURIComponent(message+"\n\n"+url)},
    {label:"🔵 Facebook",href:"https://www.facebook.com/sharer/sharer.php?u="+encUrl+"&quote="+encMessage},
    {label:"𝕏 X",href:"https://twitter.com/intent/tweet?text="+encMessage+"&url="+encUrl},
    {label:"🔷 Telegram",href:"https://t.me/share/url?url="+encUrl+"&text="+encMessage}
  ];
  const shareText=message+"\n\n"+url;
  const root=$("#modalRoot");
  if(!root)return;
  root.innerHTML='<div class="modal-backdrop"><div class="modal"><button class="modal-close" data-close>×</button><span class="eyebrow">Seller sharing</span><h2>Share your listing</h2><div class="dashboard-callout"><p style="margin:0">Your share includes a short HarvestHome message and this listing link. Where supported, the preview will show the listing’s main picture and title. Location, price, and other details remain on the listing page.</p><div style="margin-top:10px;word-break:break-all;font-size:12px">'+esc(url)+'</div></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:14px">'+socials.map(x=>'<a class="outline-btn" target="_blank" rel="noopener noreferrer" href="'+x.href+'" style="text-align:center;text-decoration:none">'+x.label+'</a>').join("")+'<button class="outline-btn" data-share-listing-image>🖼️ Share picture + link</button><button class="outline-btn" data-copy-listing-share>📋 Copy message + link</button><button class="primary-btn" data-native-listing-share>↗ More</button></div><small class="demo-note">The listing link opens the exact listing. Social platforms control whether and when they display its picture and title preview.</small></div></div>';
  $("[data-close]")?.addEventListener("click",close);
  $("[data-share-listing-image]")?.addEventListener("click",async()=>{
    const imageUrl=l.images?.[0]?.data||l.cover_url||l.image_url||l.image;
    if(!imageUrl){toast("This listing has no shareable picture.",true);return}
    if(!navigator.share||!navigator.canShare){toast("Picture sharing is not supported by this browser. Use WhatsApp to share the listing link.",true);return}
    try{
      const response=await fetch(imageUrl);
      if(!response.ok)throw new Error("Picture could not be loaded");
      const blob=await response.blob();
      if(!blob.type.startsWith("image/"))throw new Error("The listing media is not an image");
      const extension=(blob.type.split("/")[1]||"jpg").replace("jpeg","jpg").replace(/[^a-z0-9]/gi,"");
      const file=new File([blob],"harvesthome-listing."+extension,{type:blob.type});
      const title=l.title||"HarvestHome listing";
      const caption="🧡💚 "+title
        +"\n\nDiscover opportunities and share something good with someone who may need it. Together, we grow! 🧡💚"
        +"\n\nView this listing on HarvestHome:\n"+url;
      const shareData={files:[file],title,text:caption};
      if(!navigator.canShare({files:[file]})){toast("This browser cannot attach the picture. Use the WhatsApp link preview instead.",true);return}
      await navigator.share(shareData);
      toast("Listing picture and link shared.");
    }catch(e){if(e?.name!=="AbortError")toast("Could not attach the picture. Try the WhatsApp link button instead.",true)}
  });
  $("[data-copy-listing-share]")?.addEventListener("click",async()=>{
    try{await navigator.clipboard.writeText(shareText);toast("Promotional message and listing link copied.")}
    catch{window.prompt("Copy your HarvestHome share message:",shareText)}
  });
  $("[data-native-listing-share]")?.addEventListener("click",async()=>{
    try{if(navigator.share){await navigator.share({title:l.title||"HarvestHome listing",text:message,url});toast("Listing shared.")}else toast("Your browser does not provide the More share option. Use a social button.",true)}
    catch(e){if(e?.name!=="AbortError")toast("Listing could not be shared.",true)}
  });
}
async function sharePaidFeatures(){
  const u=user();
  if(!u||!authUser){auth("login");toast("Log in to share a paid feature.",true);return}
  const paid=paidFeaturesForCurrentUser();
  if(!paid.length){toast("You do not have any successful paid features to share yet.",true);return}
  const root=$("#modalRoot");
  if(!root)return;
  root.innerHTML='<div class="modal-backdrop"><div class="modal"><button class="modal-close" data-close>×</button><span class="eyebrow">Your paid features</span><h2>Share on social media</h2><p>Choose one of your successful paid HarvestHome features to share.</p><div style="display:grid;gap:10px;margin-top:14px">'+paid.map((p,i)=>'<div class="dashboard-callout" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><span><b>'+esc(p.label)+'</b>'+(p.listingTitle?" · "+esc(p.listingTitle):"")+'</span><button class="primary-btn small" data-paid-share-index="'+i+'">↗ Share</button></div>').join("")+'</div><small class="demo-note">Only successful paid features appear here. Unpaid, pending or failed payments cannot be shared.</small></div></div>';
  $("[data-close]")?.addEventListener("click",close);
  queryAll("[data-paid-share-index]").forEach(btn=>btn.addEventListener("click",()=>openSocialShare(btn.dataset.paidShareIndex)));
}

function dashTab(u,favs,mine,enq){
  if(state.dashboardTab==="profile")return profileTab(u);
  if(state.dashboardTab==="sellerReviews"&&["Admin","Moderator"].includes(u.role))return '<div class="panel-heading"><div><span class="eyebrow">Trust & safety</span><h2>Seller reviews moderation</h2></div></div><div class="dashboard-callout"><b>Review submissions and reports</b><p>Only publish feedback that follows HarvestHome rules. Hiding a review removes it from public view; it does not delete the moderation record.</p></div><div id="sellerReviewQueue"></div>';
  if(state.dashboardTab==="chats")return chatTab(u);
  if(state.dashboardTab==="notifications"){
    const ns=notificationFeed(mine);
    let html="<div class=\"panel-heading\"><div><span class=\"eyebrow\">Updates</span><h2>Notifications</h2></div>";
    if(ns.length)html+="<button class=\"outline-btn\" data-a=\"clearAllNotifications\">Clear all</button>";
     if(ns.some(n=>!n.is_read))html+="<button class=\"outline-btn\" data-a=\"markAllNotifications\">Mark all as read</button>";
    html+="</div>";
    if(ns.length){
      html+="<div class=\"notification-list\">";
      html+=ns.map(n=>"<div class=\"notification-item "+(n.is_read?"read":"unread")+" \" data-notification=\""+esc(n.id)+"\"><span class=\"notification-icon\">"+(n.type==="listing_review"?"📋":n.type==="chat_message"?"💬":"🔔")+"</span><span style=\"flex:1;min-width:0\"><b>"+esc(n.title)+"</b><p>"+esc(n.message)+"</p><small>"+new Date(n.created_at).toLocaleString()+"</small>"+(n.type==="chat_message"&&!n.is_read?"<strong style=\"display:block;margin-top:5px;color:#176b43\">💬 New message — open Chats to reply</strong>":"")+"</span><button type=\"button\" class=\"outline-btn\" data-delete-notification=\""+esc(n.id)+"\" aria-label=\"Delete notification\" style=\"flex:0 0 auto;padding:7px 10px;font-size:12px\">Delete</button></div>").join("");
      html+="</div>";
    }else{html+="<div class=\"empty-state compact\"><div>🔔</div><h3>No notifications</h3><p>You will see listing review and account updates here.</p></div>";}
    return html;
  }
  if(state.dashboardTab==="favourites"){
    const ls=listings().filter(x=>favs.includes(x.id));
    return "<div class=\"panel-heading\"><div><span class=\"eyebrow\">Saved</span><h2>Your favourites</h2></div></div>"+(ls.length?"<div class=\"listing-grid\">"+ls.map(card).join("")+"</div>":"<div class=\"empty-state compact\"><div>♡</div><h3>No favourites yet</h3><p>Save listings from any market.</p></div>");
  }
  if(state.dashboardTab==="rewards"){const r=getReward(u.email);const qualified=Number(r.points)>=100||Number(r.buyers)>=10;const gold=Number(r.points)>=250||Number(r.buyers)>=25;const nextPoints=gold?250:qualified?250:100;const nextBuyers=gold?25:qualified?25:10;return `<div class="panel-heading"><div><span class="eyebrow">Seller rewards</span><h2>Participation & referrals</h2></div><span class="status-pill ${gold?"approved":qualified?"approved":"pending"}">${gold?"Gold level":qualified?"Reward qualified":"Building points"}</span></div><div class="stat-grid"><div class="stat"><span>Total points</span><strong>${r.points}</strong></div><div class="stat"><span>Participation points</span><strong>${r.participation}</strong></div><div class="stat"><span>Recommendation points</span><strong>${r.recommendations}</strong></div><div class="stat"><span>Buyer referral points</span><strong>${r.referralPoints||0}</strong></div><div class="stat"><span>Unique buyers</span><strong>${r.buyers}</strong></div></div><div class="dashboard-callout"><b>How you earn</b><p>Creating a listing earns participation points. An approved listing earns an approval reward. Buyer recommendations and new unique buyers add referral rewards. Duplicate recommendations and repeat buyers do not count twice.</p></div><div class="dashboard-callout"><b>Next milestone</b><p>${gold?"You have reached Gold level. Keep participating to maintain momentum.":"Reach "+nextPoints+" total points or "+nextBuyers+" unique buyers to reach the next reward level."}</p></div>`;}if(state.dashboardTab==="listingPerformance"){
    const rows=state.listingPerformance||[];
    const activity=r=>{const score=Number(r.views||0)+Number(r.conversations||0)*5+Number(r.recommendations||0)*3;return score>=25?"High activity":score>=8?"Active":"Starting"};
    const top=rows.length?[...rows].sort((a,b)=>(Number(b.views||0)+Number(b.conversations||0)*5+Number(b.recommendations||0)*3)-(Number(a.views||0)+Number(a.conversations||0)*5+Number(a.recommendations||0)*3))[0]:null;
    const topCard=top?"<div class=\"dashboard-callout\"><b>🏆 Top-performing listing</b><p><strong>"+esc(top.title||"HarvestHome listing")+"</strong> is currently attracting the most activity.</p><p>👁️ "+Number(top.views||0)+" views · 💬 "+Number(top.conversations||0)+" buyer conversations · ⭐ "+Number(top.recommendations||0)+" recommendations</p><small>Keep this listing active and use its strengths as a guide when improving your other listings.</small></div>":"";
    return "<div class=\"panel-heading\"><div><span class=\"eyebrow\">Seller analytics</span><h2>Listing performance</h2></div><span class=\"result-count\">"+rows.length+" listings tracked</span></div>"+
      "<div class=\"dashboard-callout\"><b>See what is attracting buyers</b><p>Each approved listing now has its own activity picture. Views, buyer conversations and recommendations help you understand which listings are getting attention.</p></div>"+
      topCard+
      (rows.length?"<div class=\"table-wrap\"><table><thead><tr><th>Listing</th><th>Status</th><th>Views</th><th>Buyer conversations</th><th>Unique interested buyers</th><th>Recommendations</th><th>Activity</th></tr></thead><tbody>"+rows.map(r=>"<tr><td><b>"+esc(r.title||"HarvestHome listing")+"</b><small>"+esc(r.location||"")+" · "+esc(r.country||"")+"</small></td><td><span class=\"status-pill "+slug(r.status||"pending")+"\">"+esc(r.status||"pending")+"</span></td><td>"+Number(r.views||0)+"</td><td>"+Number(r.conversations||0)+"</td><td>"+Number(r.unique_buyers||0)+"</td><td>"+Number(r.recommendations||0)+"</td><td><b>"+activity(r)+"</b></td></tr>").join("")+"</tbody></table></div>":"<div class=\"empty-state compact\"><div>📊</div><h3>No listing performance yet</h3><p>Create and publish a listing. Once buyers start viewing or contacting it, the activity will appear here.</p></div>");
  }
  if(state.dashboardTab==="listings"){
    return "<div class=\"panel-heading\"><div><span class=\"eyebrow\">Seller workspace</span><h2>My listings</h2><p class=\"section-subtitle\">Publish new listings, extend free publication, or promote an approved listing.</p></div><button class=\"primary-btn\" data-a=\"newListing\">+ Create listing</button></div><div class=\"dashboard-callout\"><b>How publishing works</b><p>Choose <b>Create listing</b> to submit a new item. Approved free listings stay visible for 48 hours. Use <b>Extend +48h</b> at any time to add another 48 hours. To appear in Marketplace highlights, choose <b>Feature listing</b> and complete the Paystack payment (7 days ₦1,150 · 14 days ₦2,150 · 1 month ₦4,150).</p></div>"+(mine.length?"<div class=\"table-wrap\"><table><thead><tr><th>Listing</th><th>Market</th><th>Price</th><th>Status</th><th>Publication</th><th>Actions</th></tr></thead><tbody>"+mine.map(l=>"<tr><td><b>"+esc(l.title)+"</b>"+((l.status==="approved"&&["not_required","approved"].includes(String(l.compliance_status||"not_required"))&&!l.is_sold&&String(l.publication_plan||"").toLowerCase()!=="lifetime")|| (l.status==="approved"&&isFreeListing(l))?"<div style=\"display:flex;gap:6px;flex-wrap:wrap;margin-top:8px\">"+(l.status==="approved"&&["not_required","approved"].includes(String(l.compliance_status||"not_required"))&&!l.is_sold&&String(l.publication_plan||"").toLowerCase()!=="lifetime"?"<button type=\"button\" class=\"primary-btn\" data-feature-payment=\""+esc(l.id)+"\">⭐ Feature</button> ":"")+(l.status==="approved"&&isFreeListing(l)?"<button type=\"button\" class=\"outline-btn\" data-renew-free=\""+esc(l.id)+"\">"+(freeListingRemainingMs(l)>0?"Extend +48h":"Renew 48h")+"</button> ":"")+"</div>":"")+"</td><td>"+esc(l.country)+" · "+esc(l.location)+"</td><td>"+money(l.price,l.currency)+"</td><td><span class=\"status-pill "+slug(l.status||"pending")+"\">"+(l.status==="pending"?"Under review":l.status==="approved"?"Approved":l.status==="rejected"?"Not approved":esc(l.status||""))+"</span>"+(l.compliance_status&&l.compliance_status!=="not_required"?" <small style=\"display:block;margin-top:4px\">Documents: "+(l.compliance_status==="approved"?"Approved":l.compliance_status==="needs_more_info"?"More information requested":l.compliance_status==="rejected"?"Not accepted":"Awaiting review")+(l.compliance_review_note?" · "+esc(l.compliance_review_note):"")+"</small>":"")+(l.is_sold?" <span class=\"status-pill sold\">Sold</span>":"")+"</td><td>"+(listingPublicationExpiry(l)?"<small data-listing-countdown=\""+esc(l.id)+"\" style=\"display:block;color:#9a3412;font-weight:800\">⏳ "+esc(formatFreeCountdown(l))+"</small>":String(l.publication_plan||"free").toLowerCase()==="lifetime"?"💎 Lifetime Listing"+(l.lifetime_review_due_at?" · Review "+new Date(l.lifetime_review_due_at).toLocaleDateString("en-NG"):""):String(l.publication_plan||"free").toLowerCase().startsWith("featured")?"⭐ Featured promotion":"—")+"</td><td>"+(l.compliance_status==="rejected"||l.compliance_status==="needs_more_info"?'<button class="outline-btn" data-resubmit-docs="'+esc(l.id)+'">Upload documents</button> ':"")+(l.status!=="deleted"?"<button class=\"outline-btn\" data-edit-price=\""+esc(l.id)+"\">Edit price</button> ":"")+(l.status==="approved"&&!l.is_sold?"<button class=\"outline-btn\" data-mark-sold=\""+esc(l.id)+"\">Mark as sold</button> ":"")+(l.status==="approved"?"<button class=\"outline-btn\" data-share-listing=\""+esc(l.id)+"\">↗ Share</button> ":"")+(l.status==="approved"&&String(l.publication_plan||"").toLowerCase()!=="lifetime"?"<button class=\"outline-btn\" data-lifetime-upgrade=\""+esc(l.id)+"\">Lifetime ₦8,150</button> ":"")+(l.status==="approved"&&isFreeListing(l)?"<button class=\"outline-btn\" data-renew-free=\""+esc(l.id)+"\">"+(freeListingRemainingMs(l)>0?"Extend +48h":"Renew 48h")+"</button> ":"")+"<button class=\"danger-text\" data-del=\""+esc(l.id)+"\">Delete</button></td></tr>").join("")+"</tbody></table></div>":"<div class=\"empty-state compact\"><div>＋</div><h3>No listings yet</h3><button class=\"primary-btn\" data-a=\"newListing\">Create listing</button></div>");
  }
    if(state.dashboardTab==="payments"){
  const allPs=(state.payments||[]).filter(p=>!authUser||String(p.user_id||"")===String(authUser.id)),f=state.transactionFilterSeller,ps=filterTransactions(allPs,f);
  const successful=allPs.filter(p=>String(p.status||"").toLowerCase()==="success").length,pending=allPs.filter(p=>["initialized","pending","processing"].includes(String(p.status||"").toLowerCase())).length,failed=allPs.filter(p=>["failed","abandoned","reversed"].includes(String(p.status||"").toLowerCase())).length;
  const featurePayments=ps.filter(p=>paymentServiceInfo(p).key==="featured");
  const badgePayments=ps.filter(p=>["verification","pro","verified_pro"].includes(paymentServiceInfo(p).key));
  const otherPayments=ps.filter(p=>!["featured","verification","pro","verified_pro"].includes(paymentServiceInfo(p).key));
  const paymentTable=rows=>rows.length?'<div class="table-wrap"><table><thead><tr><th>Date</th><th>Transaction</th><th>Listing</th><th>Service</th><th>Amount</th><th>Status</th></tr></thead><tbody>'+rows.map(p=>'<tr><td>'+(p.created_at?new Date(p.created_at).toLocaleString():"—")+'</td><td><code>'+esc(p.reference||"—")+'</code></td><td><b>'+esc(p.listings?.title||"No listing linked")+'</b></td><td>'+esc(paymentServiceInfo(p).label)+'</td><td>'+money((Number(p.amount)||0)/100,p.currency||"NGN")+'</td><td><span class="status-pill '+slug(p.status||"initialized")+'">'+esc(p.status||"initialized")+'</span></td></tr>').join("")+'</tbody></table></div>':'<div class="empty-state compact"><div>🔎</div><h3>No payments in this section</h3><p>Payments matching this section will appear here when recorded.</p></div>';
  const hiddenHistory=state.paymentHistoryHiddenSeller||{featured:false,badges:false,other:false};
  const historySection=(key,label,icon,rows)=>'<details class="hh-payment-history-section" style="margin-top:18px;border:1px solid #dbe4ee;border-radius:12px;background:#fff;overflow:hidden"><summary style="cursor:pointer;list-style:none;padding:16px 18px;font-weight:800;display:flex;align-items:center;justify-content:space-between;gap:12px"><span>'+icon+' '+label+' ('+rows.length+')</span><span aria-hidden="true">⌄</span></summary><div style="padding:0 16px 16px">'+(hiddenHistory[key]?'<div class="dashboard-callout"><p>History is hidden from this view. Your original payment records are still safely stored.</p><button type="button" class="outline-btn" data-show-payment-history="'+key+'">Show history</button></div>':paymentTable(rows)+'<div style="display:flex;justify-content:flex-end;margin-top:10px"><button type="button" class="clear-btn" data-hide-payment-history="'+key+'">Clear displayed history</button></div>')+'</div></details>';
  return '<div class="panel-heading"><div><span class="eyebrow">Billing & transactions</span><h2>My payments</h2></div></div><div class="stat-grid" style="margin:12px 0 20px"><button class="primary-btn" data-a="payFeature" style="min-height:64px;white-space:normal">⭐ Pay for Featured Listing</button><button class="outline-btn" data-a="payBadge" style="min-height:64px;white-space:normal">🛡️ Pay for Badge / Seller Service</button></div>'+
    '<div class="dashboard-callout"><b>Your payments, clearly organised</b><p>Feature payments and seller badge payments are shown in separate sections below. This page is available to both buyers and sellers. History sections start closed. Clearing displayed history only hides it from this view; it never deletes your payment records.</p></div>'+
    '<div class="stat-grid"><div class="stat"><span>Total transactions</span><strong>'+allPs.length+'</strong></div><div class="stat"><span>Successful</span><strong>'+successful+'</strong></div><div class="stat"><span>Pending</span><strong>'+pending+'</strong></div><div class="stat"><span>Failed / reversed</span><strong>'+failed+'</strong></div></div>'+
    transactionFilters(f,"seller")+
    historySection("featured","Featured payments","⭐",featurePayments)+
    historySection("badges","Badge & seller service payments","🛡️",badgePayments)+
    historySection("other","Other payments","🧾",otherPayments);
}
  if(state.dashboardTab==="moderation")return adminPanel();
  if(state.dashboardTab==="revenue")return revenueDashboard();
  if(state.dashboardTab==="enquiries")return "<div class=\"panel-heading\"><div><span class=\"eyebrow\">Messages</span><h2>My enquiries</h2></div></div>"+(enq.length?enq.map(e=>"<div class=\"enquiry\"><div><b>"+esc(e.listingTitle)+"</b><p>"+esc(e.message)+"</p></div><small>"+esc(e.date)+"</small></div>").join(""):"<div class=\"empty-state compact\"><div>💬</div><h3>No enquiries yet</h3></div>");
  const p=state.sellerPerformance||{},isSeller=mine.length>0||u.role==="Seller";
  return `<div class="panel-heading"><div><span class="eyebrow">Account overview</span><h2>Your global workspace</h2></div></div><div class="stat-grid"><div class="stat"><span>Favourites</span><strong>${favs.length}</strong></div><div class="stat"><span>My listings</span><strong>${mine.length}</strong></div><div class="stat"><span>Enquiries</span><strong>${enq.length}</strong></div></div>${isSeller?`<div class="panel-heading" style="margin-top:24px"><div><span class="eyebrow">Seller performance</span><h2>Marketplace activity</h2></div></div><div class="stat-grid"><div class="stat"><span>Approved listings</span><strong>${p.approved||0}</strong></div><div class="stat"><span>Under review</span><strong>${p.pending||0}</strong></div><div class="stat"><span>Listing views</span><strong>${p.views||0}</strong></div><div class="stat"><span>Buyer conversations</span><strong>${p.chats||0}</strong></div><div class="stat"><span>Unique buyers</span><strong>${p.uniqueBuyers||0}</strong></div><div class="stat"><span>Recommendations</span><strong>${p.recommendations||0}</strong></div></div><div class="dashboard-callout"><b>Build genuine marketplace activity</b><p>Keep approved listings current, respond to buyer conversations and earn recommendations from real buyers. Your reward progress is based on verified participation.</p><button class="primary-btn" data-tab="listings">Manage listings</button></div>`:""}<div class="dashboard-callout"><b>Ready to sell internationally?</b><p>Create a listing and choose its country, location and currency.</p><button class="primary-btn" data-a="newListing">Create listing</button></div>`;

}
async function getChatConversations(){
  if(!sb||!authUser)return [];
  const {data,error}=await sb.from('conversations').select('*').or(`buyer_id.eq.${authUser.id},seller_id.eq.${authUser.id}`).order('updated_at',{ascending:false});
  if(error)throw error;
  return data||[];
}
function chatTab(u){if(!sb||!authUser)return `<div class="empty-state compact"><div>💬</div><h3>Chat is unavailable</h3><p>Connect your Supabase project to use buyer-seller chat.</p></div>`;setTimeout(loadChatsPanel,0);return `<div class="panel-heading"><div><span class="eyebrow">Buyer ↔ Seller</span><h2>Your chats</h2></div></div><div id="chatListPanel"><div class="empty-state compact"><div>⏳</div><h3>Loading chats…</h3></div></div>`}
async function loadChatsPanel(){
  const root=$("#chatListPanel");
  if(!root||!sb||!authUser)return;
  try{
    const cs=await getChatConversations();
    const {data:clearStates,error:clearError}=await sb.from('conversation_user_state')
      .select('conversation_id,cleared_at').eq('user_id',authUser.id);
    if(clearError)throw clearError;
    const clearedAtById=Object.fromEntries((clearStates||[]).map(x=>[String(x.conversation_id),x.cleared_at]));
    // A cleared chat stays out of this user's list until either participant sends a new message.
    const visibleCs=cs.filter(c=>{
      const clearedAt=clearedAtById[String(c.id)];
      if(!clearedAt)return true;
      const lastActivity=new Date(c.updated_at||c.created_at||0).getTime();
      return lastActivity>new Date(clearedAt).getTime();
    });
    if(!visibleCs.length){
      root.innerHTML=`<div class="empty-state compact"><div>💬</div><h3>No chats to show</h3><p>Your cleared chats are hidden from your list. A chat will appear again when a new message is sent. You can also open a listing and contact the other person again.</p></div>`;
      return;
    }
    const ids=visibleCs.map(c=>c.listing_id).filter(Boolean);
    const {data:ls,error}=await sb.from('listings').select('id,title,location,country,seller_id').in('id',ids);
    if(error)throw error;
    const map=Object.fromEntries((ls||[]).map(x=>[x.id,x]));
    root.innerHTML=`<div class="chat-list">${visibleCs.map(c=>{
      const l=map[c.listing_id]||{};
      const other=c.buyer_id===authUser.id?"Seller":"Buyer";
      return `<button type="button" class="chat-row" data-chat="${esc(c.id)}" data-listing="${esc(c.listing_id||"")}"><span class="chat-avatar">💬</span><span><b>${esc(l.title||"HarvestHome listing")}</b><small>${esc(other)} · ${esc(l.location||"")}, ${esc(l.country||"")}</small></span><span class="chat-arrow">→</span></button>`;
    }).join("")}</div>`;
    queryAll("[data-chat]",root).forEach(e=>e.onclick=async()=>{
      const l=listings().find(x=>String(x.id)===String(e.dataset.listing));
      if(l)await openChat(e.dataset.chat,l);
      else{
        const {data:row,error}=await sb.from('listings').select('*').eq('id',e.dataset.listing).maybeSingle();
        if(error)toast(error.message||"Could not open listing chat.",true);
        else if(row)await openChat(e.dataset.chat,{...row,title:row.title||"HarvestHome listing"});
        else toast("This listing is no longer available, but your chat history is preserved.",true);
      }
    });
  }catch(e){
    root.innerHTML=`<div class="empty-state compact"><div>⚠️</div><h3>Chats could not be loaded</h3><p>${esc(e.message||"Please try again.")}</p></div>`;
  }
}
async function contact(id){const u=user();if(!u){auth("login");toast("Log in to contact the seller.",true);return}const l=await resolveListing(id);if(!l){toast("Listing not found.",true);return}if(!sb||!authUser||!l.seller_id){toast("This listing is not connected to a seller account yet.",true);return}if(l.seller_id===authUser.id){toast("You cannot contact yourself about your own listing.",true);return}try{let {data:c,error}=await sb.from('conversations').select('*').eq('listing_id',l.id).eq('buyer_id',authUser.id).eq('seller_id',l.seller_id).maybeSingle();if(error)throw error;if(!c){const r=await sb.from('conversations').insert({listing_id:l.id,buyer_id:authUser.id,seller_id:l.seller_id}).select().single();if(r.error)throw r.error;c=r.data;try{
      await sb.rpc('record_buyer_referral',{p_seller_id:l.seller_id,p_buyer_id:authUser.id,p_listing_id:l.id});
    }catch(referralError){
      console.warn('Buyer referral could not be recorded:',referralError.message);
    }}syncListingPerformance();await openChat(c.id,l)}catch(e){toast(e.message||"Could not start the chat.",true)}}
function harvestCallId(){try{return crypto.randomUUID()}catch{return "hh-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,12)}}
function stopHarvestCallTone(){
  if(harvestCallToneTimer){clearInterval(harvestCallToneTimer);harvestCallToneTimer=null}
  if(harvestCallTonePulseTimer){clearTimeout(harvestCallTonePulseTimer);harvestCallTonePulseTimer=null}
}
function playHarvestCallBeep(frequency=660,duration=.22){
  try{
    const AudioCtx=window.AudioContext||window.webkitAudioContext;if(!AudioCtx)return;
    if(!harvestCallAudioContext)harvestCallAudioContext=new AudioCtx();
    const ctx=harvestCallAudioContext;if(ctx.state==="suspended")ctx.resume().catch(()=>{});
    const now=ctx.currentTime,osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.type="sine";osc.frequency.setValueAtTime(frequency,now);
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.12,now+.025);
    gain.gain.setValueAtTime(.12,now+Math.max(.04,duration-.06));gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
    osc.connect(gain);gain.connect(ctx.destination);osc.start(now);osc.stop(now+duration+.02);
  }catch(error){console.warn("Call sound could not play:",error?.message||error)}
}
function playHarvestCallCue(kind){
  stopHarvestCallTone();
  const cues={answered:[880,.16],connected:[1046,.2],declined:[330,.35],ended:[520,.16],missed:[392,.35]};
  const cue=cues[kind];if(cue)playHarvestCallBeep(cue[0],cue[1]);
}
function startHarvestCallRinging(kind){
  stopHarvestCallTone();
  const incoming=kind==="incoming",frequency=incoming?740:440,duration=incoming?.95:.85;
  const ring=()=>{playHarvestCallBeep(frequency,duration);if(incoming)harvestCallTonePulseTimer=setTimeout(()=>{harvestCallTonePulseTimer=null;if(activeHarvestCall?.status==="incoming")playHarvestCallBeep(880,.65)},260)};
  ring();harvestCallToneTimer=setInterval(ring,incoming?2100:3000);
}

async function cleanupHarvestCallChannel(){
  const old=harvestCallChannel;
  harvestCallChannel=null;harvestCallConversationId=null;harvestCallChannelReady=false;
  if(old&&sb){try{await sb.removeChannel(old)}catch(error){console.warn("Call channel cleanup skipped:",error?.message||error)}}
}
async function ensureHarvestCallChannel(conversationId){
  if(!sb||!authUser)throw new Error("Please log in before making a call.");
  if(harvestCallChannel&&harvestCallConversationId===conversationId&&harvestCallChannelReady)return harvestCallChannel;
  await cleanupHarvestCallChannel();
  const channel=sb.channel("hh-call:"+conversationId,{config:{private:true,broadcast:{ack:true,self:false}}});
  channel.on("broadcast",{event:"hh-call-signal"},message=>{handleHarvestCallSignal(message,conversationId).catch(error=>console.warn("Call signal could not be handled:",error?.message||error))});
  harvestCallChannel=channel;harvestCallConversationId=conversationId;
  try{
    await new Promise((resolve,reject)=>{
      let settled=false;
      const timeout=setTimeout(()=>{if(!settled){settled=true;reject(new Error("Call connection timed out. Please try again."))}},12000);
      channel.subscribe((status,error)=>{
        if(settled)return;
        if(status==="SUBSCRIBED"){settled=true;clearTimeout(timeout);resolve()}
        else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"||status==="CLOSED"){settled=true;clearTimeout(timeout);reject(error||new Error("Private call channel could not connect. The call security setup may still be pending."))}
      });
    });
    harvestCallChannelReady=true;
    return channel;
  }catch(error){
    await cleanupHarvestCallChannel();
    throw error;
  }
}
async function sendHarvestCallSignal(kind,extra={}){
  const call=activeHarvestCall,channel=harvestCallChannel;
  if(!call||!channel||!authUser)throw new Error("The call connection is not ready.");
  const result=await channel.send({type:"broadcast",event:"hh-call-signal",payload:{kind,conversationId:call.conversationId,callId:call.callId,from:authUser.id,to:call.peerId,callType:call.callType,at:Date.now(),...extra}});
  if(result&&result!=="ok"&&result.status!=="ok")throw new Error("The call signal could not be delivered. Please try again.");
}
async function handleHarvestCallSignal(message,conversationId){
  const payload=message?.payload||message;
  if(!payload||payload.conversationId!==conversationId||!authUser||payload.to!==authUser.id||payload.from!==activeChatPeerId)return;
  const kind=String(payload.kind||"");
  if(kind==="invite"){
    if(activeHarvestCall){
      const current=activeHarvestCall;
      // If both people press Call at almost the same time, use a stable user-ID
      // tie-break so both devices agree which outgoing call becomes the incoming call.
      const simultaneousOutgoing=current.role==="caller"&&current.status==="calling"&&
        current.conversationId===conversationId&&current.peerId===payload.from;
      if(simultaneousOutgoing){
        if(String(authUser.id).localeCompare(String(payload.from))>0){
          clearTimeout(current.timeout);
          stopHarvestCallTone();
          activeHarvestCall={conversationId,callId:payload.callId,peerId:payload.from,callType:payload.callType==="video"?"video":"audio",role:"receiver",status:"incoming",pc:null,localStream:null,remoteStream:null,pendingCandidates:[],muted:false,cameraOff:false};
          updateHarvestCallUI();startHarvestCallRinging("incoming");
        }
        // The lower user ID keeps the outgoing call; the higher user ID yields.
        return;
      }
      if(current.role==="receiver"&&current.callId===payload.callId)return;
      try{await harvestCallChannel.send({type:"broadcast",event:"hh-call-signal",payload:{kind:"busy",conversationId,callId:payload.callId,from:authUser.id,to:payload.from,at:Date.now()}})}catch{}
      return;
    }
    activeHarvestCall={conversationId,callId:payload.callId,peerId:payload.from,callType:payload.callType==="video"?"video":"audio",role:"receiver",status:"incoming",pc:null,localStream:null,remoteStream:null,pendingCandidates:[],muted:false,cameraOff:false};
    updateHarvestCallUI();startHarvestCallRinging("incoming");return;
  }
  const call=activeHarvestCall;
  if(!call||payload.callId!==call.callId||payload.from!==call.peerId)return;
  if(kind==="accept"&&call.role==="caller"&&call.status==="calling"){
    stopHarvestCallTone();playHarvestCallCue("answered");clearTimeout(call.timeout);
    try{
      call.status="connecting";updateHarvestCallUI();
      await prepareHarvestCallMedia(call);await createHarvestPeerConnection(call);
      const offer=await call.pc.createOffer();await call.pc.setLocalDescription(offer);
      await sendHarvestCallSignal("offer",{description:call.pc.localDescription});
      call.status="connecting";updateHarvestCallUI();
    }catch(error){toast(error.message||"Could not start the call.",true);await endHarvestCall("failed",true)}
    return;
  }
  if(kind==="offer"&&call.role==="receiver"&&call.status==="connecting"){
    try{
      if(!call.pc){await prepareHarvestCallMedia(call);await createHarvestPeerConnection(call)}
      await call.pc.setRemoteDescription(payload.description);await flushHarvestIceCandidates(call);
      const answer=await call.pc.createAnswer();await call.pc.setLocalDescription(answer);
      await sendHarvestCallSignal("answer",{description:call.pc.localDescription});
    }catch(error){toast(error.message||"Could not answer the call.",true);await endHarvestCall("failed",true)}
    return;
  }
  if(kind==="answer"&&call.role==="caller"&&call.pc){
    try{await call.pc.setRemoteDescription(payload.description);await flushHarvestIceCandidates(call)}
    catch(error){toast("The call connection could not be completed.",true);await endHarvestCall("failed",true)}
    return;
  }
  if(kind==="ice"&&payload.candidate){
    // ICE candidates can arrive before the receiver has processed the offer
    // and created its RTCPeerConnection. Keep them on the active call instead
    // of dropping them; flushHarvestIceCandidates() applies them after the
    // remote description is set on either side.
    try{
      const candidate=new RTCIceCandidate(payload.candidate);
      if(call.pc?.remoteDescription)await call.pc.addIceCandidate(candidate);
      else call.pendingCandidates.push(candidate);
    }catch(error){console.warn("A call network candidate was skipped:",error?.message||error)}
    return;
  }
  if(kind==="decline"||kind==="busy"||kind==="end"){
    const note=kind==="decline"?"The other person declined the call.":kind==="busy"?"The other person is already on another call.":"The other person ended the call.";
    await endHarvestCall(kind,false);if(kind!=="end")toast(note);
  }
}
async function prepareHarvestCallMedia(call){
  if(!navigator.mediaDevices?.getUserMedia)throw new Error("Your browser does not support voice/video calls. Please use an updated browser over HTTPS.");
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:call.callType==="video"?{facingMode:"user"}:false});
    if(activeHarvestCall!==call){stream.getTracks().forEach(track=>track.stop());throw new Error("This call has already ended.")}
    call.localStream=stream;
  }
  catch(error){
    if(error?.name==="NotAllowedError"||error?.name==="PermissionDeniedError")throw new Error("Please allow microphone"+(call.callType==="video"?" and camera":"")+" access to make this call.");
    if(error?.name==="NotFoundError"||error?.name==="DevicesNotFoundError")throw new Error("A required microphone or camera could not be found on this device.");
    throw new Error(error?.message||"Your microphone or camera could not be started.");
  }
  updateHarvestCallUI();
}
async function getHarvestIceServers(){
  const fallback=[
    {urls:"stun:stun.cloudflare.com:3478"},
    {urls:"stun:stun.l.google.com:19302"},
    {urls:"stun:stun1.l.google.com:19302"},
    {urls:"stun:global.stun.twilio.com:3478"}
  ];
  if(!sb)return fallback;
  try{
    const {data,error}=await sb.auth.getSession();
    if(error)throw error;
    const token=data?.session?.access_token;
    if(!token)return fallback;
    const response=await fetch("/api/rtc/ice-servers",{method:"GET",headers:{Authorization:"Bearer "+token},cache:"no-store",credentials:"same-origin"});
    if(!response.ok){
      if(response.status!==503)console.warn("TURN relay credentials are unavailable; using STUN fallback.",response.status);
      return fallback;
    }
    const payload=await response.json();
    return Array.isArray(payload.iceServers)&&payload.iceServers.length?payload.iceServers:fallback;
  }catch(error){
    console.warn("TURN relay lookup skipped; using STUN fallback:",error?.message||error);
    return fallback;
  }
}
async function createHarvestPeerConnection(call){
  if(activeHarvestCall!==call)throw new Error("This call has already ended.");
  if(typeof RTCPeerConnection==="undefined")throw new Error("This browser does not support WebRTC calling.");
  // Prefer short-lived TURN credentials from the Worker when configured;
  // otherwise use the public STUN fallback without exposing any relay secrets.
  const iceServers=await getHarvestIceServers();
  if(activeHarvestCall!==call)throw new Error("This call has already ended.");
  const pc=new RTCPeerConnection({iceServers});
  call.pc=pc;
  clearTimeout(call.connectTimeout);
  call.connectTimeout=setTimeout(()=>{
    if(activeHarvestCall===call&&call.status!=="connected"){
      toast("The other person answered, but the audio/video route could not be established. This network may require a TURN relay.",true);
      endHarvestCall("network-timeout",true);
    }
  },25000);
  (call.localStream?.getTracks()||[]).forEach(track=>pc.addTrack(track,call.localStream));
  pc.onicecandidate=event=>{
    if(event.candidate&&activeHarvestCall===call)sendHarvestCallSignal("ice",{candidate:event.candidate.toJSON?event.candidate.toJSON():event.candidate}).catch(error=>console.warn("Call network candidate could not be sent:",error?.message||error));
  };
  pc.ontrack=event=>{
    if(activeHarvestCall!==call)return;
    if(event.streams&&event.streams[0]){
      call.remoteStream=event.streams[0];
    }else{
      if(!call.remoteStream)call.remoteStream=new MediaStream();
      if(!call.remoteStream.getTracks().some(track=>track.id===event.track.id))call.remoteStream.addTrack(event.track);
    }
    // Reattach after the call panel has rendered its media elements.
    updateHarvestCallUI();
    setTimeout(()=>playHarvestRemoteMedia(call),0);
  };
  pc.oniceconnectionstatechange=()=>{
    if(activeHarvestCall!==call)return;
    call.iceState=pc.iceConnectionState;
    if(pc.iceConnectionState==="failed"){
      toast("The devices could not establish a direct media route. This network may require a TURN relay.",true);
      endHarvestCall("network-failed",true);
    }else if(pc.iceConnectionState==="connected"||pc.iceConnectionState==="completed"){clearTimeout(call.connectTimeout);call.connectTimeout=null;
      if(call.status!=="connected")playHarvestCallCue("connected");call.status="connected";call.connectedAt=call.connectedAt||Date.now();updateHarvestCallUI();
    }else if(pc.iceConnectionState==="disconnected"){
      call.status="reconnecting";updateHarvestCallUI();
    }
  };
  pc.onconnectionstatechange=()=>{
    if(activeHarvestCall!==call)return;
    call.connectionState=pc.connectionState;
    if(pc.connectionState==="connected"){clearTimeout(call.connectTimeout);call.connectTimeout=null;if(call.status!=="connected")playHarvestCallCue("connected");call.status="connected";call.connectedAt=call.connectedAt||Date.now();updateHarvestCallUI()}
    else if(pc.connectionState==="failed"&&pc.iceConnectionState!=="failed"){
      toast("The call connection failed. Please try both devices on the same Wi-Fi or mobile network.",true);
      endHarvestCall("network-failed",true);
    }
  };
  return pc;
}
function playHarvestRemoteMedia(call){
  if(activeHarvestCall!==call||!call.remoteStream)return;
  const panel=$("#hhCallPanel");if(!panel)return;
  const media=[$("#hhRemoteVideo",panel),$("#hhRemoteAudio",panel)].filter(Boolean);
  media.forEach(element=>{
    if(element.srcObject!==call.remoteStream)element.srcObject=call.remoteStream;
    element.muted=false;element.volume=1;
    const attempt=element.play?.();
    if(attempt&&typeof attempt.catch==="function")attempt.catch(error=>{
      call.playbackBlocked=true;
      const hint=$("#hhCallPlaybackHint",panel);
      if(hint)hint.textContent="Your browser blocked automatic playback. Tap the play button on the other person's media to hear/see them.";
    });
  });
}
async function flushHarvestIceCandidates(call){
  if(!call.pc?.remoteDescription)return;
  const pending=call.pendingCandidates.splice(0);
  for(const candidate of pending){try{await call.pc.addIceCandidate(candidate)}catch(error){console.warn("A queued call network candidate was skipped:",error?.message||error)}}
}
async function flushHarvestMissedCalls(){
  if(!sb||!authUser)return;
  const pending=json(KEYS.missedCalls,[]),remaining=[];
  for(const item of pending){
    if(!item||item.senderId!==authUser.id){remaining.push(item);continue}
    try{
      const {data:existing,error:lookupError}=await sb.from("messages").select("id").eq("conversation_id",item.conversationId).eq("sender_id",authUser.id).eq("body",item.body).limit(1);
      if(lookupError)throw lookupError;
      if(!existing?.length){const {error:insertError}=await sb.from("messages").insert({conversation_id:item.conversationId,sender_id:authUser.id,body:item.body});if(insertError)throw insertError}
      const {error:updateError}=await sb.from("conversations").update({updated_at:item.createdAt}).eq("id",item.conversationId);
      if(updateError)throw updateError;
    }catch(error){remaining.push(item);console.warn("Missed-call note will be retried when connected:",error?.message||error)}
  }
  put(KEYS.missedCalls,remaining);
}
window.addEventListener("online",()=>{if(authUser)flushHarvestMissedCalls().catch(error=>console.warn("Missed-call retry skipped:",error?.message||error))});
async function recordHarvestMissedCall(call){
  if(!call||call.role!=="caller"||!authUser?.id)return;
  const item={conversationId:call.conversationId,callId:call.callId,callType:call.callType==="video"?"video":"audio",senderId:authUser.id,createdAt:new Date().toISOString(),body:"[[HH_MISSED_CALL:"+call.callId+":"+(call.callType==="video"?"video":"audio")+"]]"};
  const pending=json(KEYS.missedCalls,[]);if(!pending.some(x=>x?.callId===item.callId)){pending.push(item);put(KEYS.missedCalls,pending)}
  await flushHarvestMissedCalls();
}
async function startHarvestCall(callType){
  if(!sb||!authUser){toast("Please log in before making a call.",true);return}
  if(activeHarvestCall){toast("A call is already active in this chat.",true);return}
  if(!activeChatPeerId||!activeChatConversationId){toast("The other chat participant could not be verified.",true);return}
  try{
    await ensureHarvestCallChannel(activeChatConversationId);
    const call={conversationId:activeChatConversationId,callId:harvestCallId(),peerId:activeChatPeerId,callType:callType==="video"?"video":"audio",role:"caller",status:"calling",pc:null,localStream:null,remoteStream:null,pendingCandidates:[],muted:false,cameraOff:false};
    activeHarvestCall=call;updateHarvestCallUI();startHarvestCallRinging("outgoing");await sendHarvestCallSignal("invite");
    call.timeout=setTimeout(()=>{if(activeHarvestCall===call){toast("No answer. A missed-call note will be saved in this chat.");endHarvestCall("no-answer",true)}},45000);
  }catch(error){activeHarvestCall=null;updateHarvestCallUI();toast(error.message||"Calls are not available yet. Please try again later.",true)}
}
async function acceptHarvestCall(){
  const call=activeHarvestCall;if(!call||call.role!=="receiver"||call.status!=="incoming")return;
  try{stopHarvestCallTone();playHarvestCallCue("answered");call.status="connecting";updateHarvestCallUI();await prepareHarvestCallMedia(call);await createHarvestPeerConnection(call);await sendHarvestCallSignal("accept")}
  catch(error){toast(error.message||"Could not accept the call.",true);await endHarvestCall("failed",true)}
}
async function endHarvestCall(reason="ended",notifyPeer=true){
  const call=activeHarvestCall;if(!call)return;
  stopHarvestCallTone();if(reason==="declined"||reason==="decline"||reason==="busy")playHarvestCallCue("declined");else if(reason==="no-answer")playHarvestCallCue("missed");else if(reason==="ended"||reason==="end")playHarvestCallCue("ended");
  activeHarvestCall=null;clearTimeout(call.timeout);clearTimeout(call.connectTimeout);
  if(reason==="no-answer"&&call.role==="caller"){try{await recordHarvestMissedCall(call)}catch(error){console.warn("Missed-call note could not be queued:",error?.message||error)}}
  if(notifyPeer&&harvestCallChannel&&authUser){
    const kind=reason==="declined"?"decline":"end";
    try{await harvestCallChannel.send({type:"broadcast",event:"hh-call-signal",payload:{kind,conversationId:call.conversationId,callId:call.callId,from:authUser.id,to:call.peerId,reason,at:Date.now()}})}catch{}
  }
  try{call.pc?.close()}catch{}
  (call.localStream?.getTracks()||[]).forEach(track=>{try{track.stop()}catch{}});
  (call.remoteStream?.getTracks()||[]).forEach(track=>{try{track.stop()}catch{}});
  updateHarvestCallUI();
}
function updateHarvestCallUI(){
  const panel=$("#hhCallPanel");if(!panel)return;
  const call=activeHarvestCall;
  if(!call){panel.hidden=true;panel.innerHTML="";queryAll("[data-hh-start-call]").forEach(button=>button.disabled=false);return}
  queryAll("[data-hh-start-call]").forEach(button=>button.disabled=true);
  panel.hidden=false;let body="";
  if(call.status==="incoming"){
    body='<div class="hh-call-status"><b>Incoming '+(call.callType==="video"?"video":"voice")+' call</b><span>Someone in this private conversation is calling you.</span></div><div class="hh-call-buttons"><button type="button" class="primary-btn" data-hh-call-accept>Accept</button><button type="button" class="outline-btn" data-hh-call-decline>Decline</button></div>';
  }else if(call.status==="calling"){
    body='<div class="hh-call-status"><b>Calling…</b><span>Waiting for the other person to answer.</span></div><div class="hh-call-buttons"><button type="button" class="outline-btn" data-hh-call-end>Cancel call</button></div>';
  }else{
    body='<div class="hh-call-status"><b>'+(call.status==="connected"?"Call connected":"Connecting call…")+'</b><span>'+(call.callType==="video"?"Video call":"Voice call")+' · '+(call.status==="connected"?"You are now connected.":"Please wait while the devices connect.")+'</span></div>'+
      (call.callType==="video"?'<div class="hh-call-videos"><video id="hhRemoteVideo" autoplay playsinline controls></video><video id="hhLocalVideo" autoplay muted playsinline></video></div>':'<audio id="hhRemoteAudio" autoplay controls></audio>')+
      '<small id="hhCallPlaybackHint" class="hh-call-hint" aria-live="polite"></small>'+
      '<div class="hh-call-buttons"><button type="button" class="outline-btn" data-hh-call-mute>'+(call.muted?"Unmute microphone":"Mute microphone")+'</button>'+
      (call.callType==="video"?'<button type="button" class="outline-btn" data-hh-call-camera>'+(call.cameraOff?"Turn camera on":"Turn camera off")+'</button>':'')+
      '<button type="button" class="outline-btn danger" data-hh-call-end>End call</button></div>';
  }
  panel.innerHTML=body;
  const remoteVideo=$("#hhRemoteVideo",panel),localVideo=$("#hhLocalVideo",panel),remoteAudio=$("#hhRemoteAudio",panel);
  if(remoteVideo&&call.remoteStream){remoteVideo.srcObject=call.remoteStream;remoteVideo.muted=false;remoteVideo.volume=1;remoteVideo.play?.().catch(()=>{const hint=$("#hhCallPlaybackHint",panel);if(hint)hint.textContent="Tap the play button on the remote video if your browser blocks automatic playback."})}
  if(localVideo&&call.localStream){localVideo.srcObject=call.localStream;localVideo.muted=true;localVideo.play?.().catch(()=>{})}
  if(remoteAudio&&call.remoteStream){remoteAudio.srcObject=call.remoteStream;remoteAudio.muted=false;remoteAudio.volume=1;remoteAudio.play?.().catch(()=>{const hint=$("#hhCallPlaybackHint",panel);if(hint)hint.textContent="Tap the play button to hear the other person."})}
  $("#hhCallPanel [data-hh-call-accept]")?.addEventListener("click",acceptHarvestCall);
  $("#hhCallPanel [data-hh-call-decline]")?.addEventListener("click",()=>endHarvestCall("declined",true));
  $("#hhCallPanel [data-hh-call-end]")?.addEventListener("click",()=>endHarvestCall("ended",true));
  $("#hhCallPanel [data-hh-call-mute]")?.addEventListener("click",()=>{
    const current=activeHarvestCall;if(!current)return;current.muted=!current.muted;(current.localStream?.getAudioTracks()||[]).forEach(track=>track.enabled=!current.muted);updateHarvestCallUI();
  });
  $("#hhCallPanel [data-hh-call-camera]")?.addEventListener("click",()=>{
    const current=activeHarvestCall;if(!current)return;current.cameraOff=!current.cameraOff;(current.localStream?.getVideoTracks()||[]).forEach(track=>track.enabled=!current.cameraOff);updateHarvestCallUI();
  });
}

async function openHarvestCallChannelForChat(conversationId){
  activeChatConversationId=conversationId;activeChatPeerId=null;
  const {data:conversation,error}=await sb.from("conversations").select("buyer_id,seller_id").eq("id",conversationId).maybeSingle();
  if(error)throw error;if(!conversation)throw new Error("This conversation is no longer available.");
  if(conversation.buyer_id===authUser.id)activeChatPeerId=conversation.seller_id;
  else if(conversation.seller_id===authUser.id)activeChatPeerId=conversation.buyer_id;
  else throw new Error("You are not a participant in this conversation.");
  if(!activeChatPeerId)throw new Error("The other chat participant could not be verified.");
  updateHarvestCallHint();
  await ensureHarvestCallChannel(conversationId);
}

async function openChat(conversationId,listing){
  const id=String(conversationId||"").trim();
  if(!id)return;
  try{localStorage.setItem(HH_ACTIVE_CHAT_KEY,JSON.stringify({id,userId:authUser?.id||null,listingId:listing?.id||null,title:String(listing?.title||"HarvestHome listing")}))}catch{}
  if(activeChatConversationId===id&&$("#modalRoot .chat-modal"))return;
  if(chatOpeningConversationId===id&&chatOpeningPromise)return chatOpeningPromise;
  const token=++chatOpenSequence;
  chatOpeningConversationId=id;
  const opening=(async()=>{
    clearInterval(chatTimer);chatTimer=null;
    activeChatConversationId=id;activeChatPeerId=null;
    if(activeHarvestCall)await endHarvestCall("ended",true);
    await cleanupHarvestCallChannel();
    if(token!==chatOpenSequence)return;
    await renderChatModal(id,listing,false,token);
    if(token!==chatOpenSequence)return;
    try{await openHarvestCallChannelForChat(id)}
    catch(error){console.warn("Voice/video call channel is not ready:",error?.message||error);const hint=$("#hhCallHint");if(hint)hint.textContent="Voice/video calling is temporarily unavailable. You can still send messages."}
    if(token!==chatOpenSequence)return;
    chatTimer=setInterval(()=>{
      if(token===chatOpenSequence&&activeChatConversationId===id)renderChatModal(id,listing,true,token);
    },5000);
  })();
  chatOpeningPromise=opening;
  try{await opening}
  finally{if(token===chatOpenSequence){chatOpeningPromise=null;chatOpeningConversationId=null}}
}
async function renderChatModal(conversationId,listing,silent=false,openToken=chatOpenSequence){
  if(!sb||!authUser)return;
  if(!silent)$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal wide chat-modal"><div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap"><button type="button" class="outline-btn" data-chat-clear>Clear chat</button><button class="modal-close" data-chat-close>×</button></div><span class="eyebrow">Private buyer ↔ seller chat</span><h2>${esc(listing?.title||"HarvestHome listing")}</h2><div class="hh-call-actions"><button type="button" class="outline-btn" data-hh-start-call="audio">📞 Voice call</button><button type="button" class="outline-btn" data-hh-start-call="video">🎥 Video call</button></div><small id="hhCallHint" class="hh-call-hint">Preparing your secure chat…</small><details class="hh-call-guidelines" style="margin:10px 0;padding:10px 12px;border:1px solid #dce7dd;border-radius:12px;background:#f7fbf7"><summary style="cursor:pointer;font-weight:800;color:#174d28">🛡️ Voice &amp; video call guidelines</summary><ul style="margin:9px 0 0;padding-left:20px;line-height:1.55;color:#425247"><li>Only call the buyer or seller connected to this private conversation. Both people must be logged in and keep this conversation open to receive calls.</li><li>Ask for and respect the other person’s consent. Decline or end a call whenever you feel uncomfortable.</li><li>Be respectful. Do not threaten, harass, bully, intimidate or use calls to spam or scam another user.</li><li>Do not record, screenshot, publish or share another person’s call, image or voice without their permission and any consent required by law.</li><li>Never share your password, one-time verification code, card PIN or banking credentials during a call.</li><li>Use calls to discuss a listing, but independently verify property documents, goods, identity and payment details before making decisions or sending money.</li><li>Report suspicious behaviour or abuse to HarvestHome support.</li></ul></details><section id="hhCallPanel" class="hh-call-panel" hidden></section><div id="chatMessages" class="chat-messages"><div class="chat-empty">Loading your messages…</div></div><form id="chatForm" class="chat-form"><textarea name="message" rows="2" maxlength="1800" placeholder="Write a message to the seller…"></textarea><div class="chat-composer-actions"><label class="chat-photo-btn" for="chatPhotoInput" title="Send a photo">📷 Photo</label><input id="chatPhotoInput" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden><button class="primary-btn" type="submit">Send message</button></div></form><small class="demo-note">Messages are stored securely in Supabase and only the buyer and seller can access this conversation. Clear chat hides the earlier messages only from your own view; it does not delete them for the other person.</small></div></div>`;
  try{
    const {data:clearState,error:clearError}=await sb.from('conversation_user_state')
      .select('cleared_at').eq('conversation_id',conversationId).eq('user_id',authUser.id).maybeSingle();
    if(clearError)throw clearError;
    if(openToken!==chatOpenSequence||String(activeChatConversationId)!==String(conversationId))return;
    const {data:allMsgs,error}=await sb.from('messages')
      .select('id,sender_id,body,created_at').eq('conversation_id',conversationId).order('created_at',{ascending:true});
    if(error)throw error;
    if(openToken!==chatOpenSequence||String(activeChatConversationId)!==String(conversationId))return;
    const clearedAt=clearState?.cleared_at?new Date(clearState.cleared_at).getTime():0;
    const msgs=(allMsgs||[]).filter(m=>!clearedAt||new Date(m.created_at).getTime()>clearedAt);
        updateHarvestCallHint();
    const box=$("#chatMessages");
    if(!box)return;
    const renderedMsgs=await Promise.all(msgs.map(async m=>{
      const callMatch=String(m.body||"").match(CHAT_CALL_MARKER);
      const imageMatch=String(m.body||"").match(CHAT_IMAGE_MARKER);let content="";
      if(callMatch){const kind=callMatch[2];content='<div class="hh-chat-call-event"><b>'+(kind==="video"?"🎥 Missed video call":"📞 Missed voice call")+'</b><p>The other participant tried to reach you. You can call back from this chat.</p></div>'}
      else if(imageMatch){const path=imageMatch[1];let cached=chatImageUrlCache.get(path);
        if(!cached||cached.expiresAt<Date.now()+60000){const signed=await sb.storage.from("chat-media").createSignedUrl(path,3600);if(signed.error)throw signed.error;cached={url:signed.data.signedUrl,expiresAt:Date.now()+3500000};chatImageUrlCache.set(path,cached)}
        content='<a class="chat-image-link" href="'+esc(cached.url)+'" target="_blank" rel="noopener noreferrer"><img class="chat-image" src="'+esc(cached.url)+'" alt="Photo shared in this conversation" loading="lazy"></a>'+(imageMatch[2]?'<p>'+esc(imageMatch[2])+'</p>':"");
      }else{content="<p>"+esc(m.body)+"</p>"}
      return '<div class="chat-bubble '+(m.sender_id===authUser.id?"mine":"theirs")+'">'+content+'<small>'+new Date(m.created_at).toLocaleString()+'</small>'+(m.sender_id===authUser.id?'<div class="chat-actions">'+(!imageMatch?'<button type="button" class="chat-action" data-msg-edit="'+esc(m.id)+'">Edit</button>':"")+'<button type="button" class="chat-action danger" data-msg-delete="'+esc(m.id)+'">Delete</button></div>':"")+'</div>';
    }));
    if(openToken!==chatOpenSequence||String(activeChatConversationId)!==String(conversationId))return;
    box.innerHTML=renderedMsgs.join("")||'<div class="chat-empty">No messages to show. Send a message or photo to continue this conversation.</div>';
    box.scrollTop=box.scrollHeight;
    queryAll("[data-msg-edit]",box).forEach(btn=>{btn.onclick=()=>editChatMessage(btn.dataset.msgEdit,conversationId,listing)});
    queryAll("[data-msg-delete]",box).forEach(btn=>{btn.onclick=()=>deleteChatMessage(btn.dataset.msgDelete,conversationId,listing)});
    if(!silent){
      const closeBtn=$("#modalRoot [data-chat-close]");
      if(closeBtn)closeBtn.onclick=async()=>{clearInterval(chatTimer);chatTimer=null;if(activeHarvestCall)await endHarvestCall("ended",true);await cleanupHarvestCallChannel();activeChatConversationId=null;activeChatPeerId=null;close()};
      queryAll("[data-hh-start-call]").forEach(button=>{button.onclick=()=>startHarvestCall(button.dataset.hhStartCall)});
      const clearBtn=$("#modalRoot [data-chat-clear]");
      if(clearBtn)clearBtn.onclick=()=>clearChatForMe(conversationId,listing);
      const form=$("#chatForm");
      if(form){
        const chatDraftKey="hh_chat_draft_"+String(conversationId);
        const messageBox=form.querySelector('[name="message"]');
        try{if(messageBox)messageBox.value=sessionStorage.getItem(chatDraftKey)||""}catch{}
        if(messageBox)messageBox.addEventListener("input",()=>{try{sessionStorage.setItem(chatDraftKey,messageBox.value)}catch{}});
        form.onsubmit=e=>{e.preventDefault();sendChatMessage(e,conversationId,listing)};
      }
      const photoInput=$("#chatPhotoInput");
      if(photoInput)photoInput.onchange=()=>{const file=photoInput.files&&photoInput.files[0];if(file)sendChatPhoto(file,conversationId,listing,form);photoInput.value=""};
    }
  }catch(e){
    if(openToken!==chatOpenSequence||String(activeChatConversationId)!==String(conversationId))return;
    if(!silent){
      const box=$("#chatMessages");
      if(box)box.innerHTML='<div class="chat-empty">Your chat is open, but messages could not load. Check your connection and try opening the chat again.</div>';
      toast(e.message||"Could not load chat messages.",true);
    }else{
      console.warn("Chat refresh skipped:",e?.message||e);
    }
  }
}
async function editChatMessage(messageId,conversationId,listing){if(!sb||!authUser)return;try{const {data:m,error}=await sb.from('messages').select('id,sender_id,body').eq('id',messageId).maybeSingle();if(error)throw error;if(!m||m.sender_id!==authUser.id)throw new Error("You can only edit your own messages.");const next=window.prompt("Edit your message:",m.body);if(next===null)return;const body=String(next).trim();if(!body){toast("Message cannot be empty.",true);return}if(body.length>2000){toast("Message must be 2000 characters or less.",true);return}const {error:updateError}=await sb.from('messages').update({body}).eq('id',messageId).eq('sender_id',authUser.id);if(updateError)throw updateError;await renderChatModal(conversationId,listing,true)}catch(err){toast(err.message||"Message could not be edited.",true)}}
async function deleteChatMessage(messageId,conversationId,listing){if(!sb||!authUser)return;if(!window.confirm("Delete this message? This cannot be undone."))return;try{const {data:message,error:readError}=await sb.from("messages").select("id,sender_id,body").eq("id",messageId).maybeSingle();if(readError)throw readError;if(!message||message.sender_id!==authUser.id)throw new Error("You can only delete your own messages.");const match=String(message.body||"").match(CHAT_IMAGE_MARKER);const {error}=await sb.from("messages").delete().eq("id",messageId).eq("sender_id",authUser.id);if(error)throw error;if(match){try{await sb.storage.from("chat-media").remove([match[1]])}catch(storageError){console.warn("Deleted chat photo could not be removed from storage:",storageError.message)}}await renderChatModal(conversationId,listing,true)}catch(err){toast(err.message||"Message could not be deleted.",true)}}
async function clearChatForMe(conversationId,listing){
  if(!sb||!authUser)return;
  if(!window.confirm("Clear this chat from your view? This only hides the earlier messages for you. It will NOT delete messages or change the other person's chat. You can continue chatting later."))return;
  try{
    const {error}=await sb.from('conversation_user_state').upsert({
      conversation_id:conversationId,
      user_id:authUser.id,
      cleared_at:new Date().toISOString()
    },{onConflict:'conversation_id,user_id'});
    if(error)throw error;
    await renderChatModal(conversationId,listing,true);
    toast("Chat cleared from your view. The other person's messages and chat are preserved.");
  }catch(e){
    toast(e.message||"Could not clear this chat. Please try again.",true);
  }
}
async function sendChatPhoto(file,conversationId,listing,form){
  if(!sb||!authUser)return;
  if(!file.type||!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)){toast("Please choose a JPG, PNG, WEBP, or GIF image.",true);return}
  if(file.size>5*1024*1024){toast("Chat photos must be 5 MB or smaller.",true);return}
  const caption=String(form?.querySelector('[name="message"]')?.value||"").trim();if(caption.length>1800){toast("Photo caption must be 1,800 characters or less.",true);return}
  const photoBtn=form?.querySelector(".chat-photo-btn");if(photoBtn){photoBtn.classList.add("uploading");photoBtn.textContent="Uploading…";photoBtn.style.pointerEvents="none"}
  let uploadedPath=null;
  try{const result=await sb.from("conversations").select("id,buyer_id,seller_id,listing_id").eq("id",conversationId).maybeSingle();if(result.error)throw result.error;const conversation=result.data;
    if(!conversation)throw new Error("Chat conversation no longer exists.");if(conversation.buyer_id!==authUser.id&&conversation.seller_id!==authUser.id)throw new Error("You are not a participant in this chat.");
    const ext=({"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"})[file.type];const path=authUser.id+"/"+conversationId+"/"+Date.now()+"-"+Math.random().toString(36).slice(2,10)+"."+ext;
    const upload=await sb.storage.from("chat-media").upload(path,file,{upsert:false,contentType:file.type});if(upload.error)throw upload.error;uploadedPath=path;
    const body="[[HH_CHAT_IMAGE:"+path+"]]"+(caption?"\n"+caption:"");const inserted=await sb.from("messages").insert({conversation_id:conversationId,sender_id:authUser.id,body});if(inserted.error)throw inserted.error;
    const updated=await sb.from("conversations").update({updated_at:new Date().toISOString()}).eq("id",conversationId);if(updated.error)throw updated.error;
    const recipientId=conversation.buyer_id===authUser.id?conversation.seller_id:conversation.buyer_id;if(recipientId&&recipientId!==authUser.id)await createNotification(recipientId,"chat_message","New photo in chat",'A chat participant shared a photo about "'+(listing?.title||"this listing")+'".',listing?.id||conversation.listing_id||null);
    if(form)form.reset();await renderChatModal(conversationId,listing,true);toast("Photo sent successfully.");
  }catch(err){if(uploadedPath){try{await sb.storage.from("chat-media").remove([uploadedPath])}catch(cleanupError){console.warn("Unused chat photo cleanup failed:",cleanupError.message)}}toast(err.message||"Photo could not be sent. Please try again.",true)}
  finally{if(photoBtn){photoBtn.classList.remove("uploading");photoBtn.textContent="📷 Photo";photoBtn.style.pointerEvents=""}}
}
async function sendChatMessage(e,conversationId,listing){
  e.preventDefault();
  const message=String(new FormData(e.target).get('message')||"").trim();
  if(!message||!sb||!authUser)return;
  try{
    const {data:conversation,error:conversationError}=await sb.from('conversations').select('id,buyer_id,seller_id,listing_id').eq('id',conversationId).maybeSingle();
    if(conversationError)throw conversationError;
    if(!conversation)throw new Error("Chat conversation no longer exists.");
    if(conversation.buyer_id!==authUser.id&&conversation.seller_id!==authUser.id)throw new Error("You are not a participant in this chat.");
    const {error}=await sb.from('messages').insert({conversation_id:conversationId,sender_id:authUser.id,body:message});
    if(error)throw error;
    const {error:updateError}=await sb.from('conversations').update({updated_at:new Date().toISOString()}).eq('id',conversationId);
    if(updateError)throw updateError;
    if(conversation.buyer_id===authUser.id&&listing?.id)await sb.from('enquiries').insert({listing_id:listing.id,buyer_id:authUser.id,message});
    if(conversation.buyer_id===authUser.id&&conversation.seller_id){
      await createNotification(conversation.seller_id,'chat_message','New buyer message',`A buyer sent you a new message about "${listing?.title||"your listing"}".`,listing?.id||conversation.listing_id||null);
    }
    e.target.reset();
    try{sessionStorage.removeItem("hh_chat_draft_"+String(conversationId))}catch{}
    await renderChatModal(conversationId,listing,true);
  }catch(err){toast(err.message||"Message could not be sent.",true)}
}
function paymentModal(preselectedListingId="",paymentType="all"){
  let u=user();if(!u){auth("login");return}
  const mine=json(KEYS.sellerListings,[]).filter(l=>authUser&&String(l.seller_id)===String(authUser.id)&&l.status!=="deleted");
  const selected=mine.find(l=>String(l.id)===String(preselectedListingId))||mine.find(l=>l.status==="approved")||mine[0];
  const listingOptions=mine.map(l=>'<option value="'+esc(l.id)+'" '+(selected&&String(selected.id)===String(l.id)?"selected":"")+'>'+esc(l.title)+' — '+esc(l.location||l.country||"")+'</option>').join("");
  const listingField='<label id="paymentListingField">Listing<select name="listing_id" '+(mine.length?"":"disabled")+'><option value="">Select the listing this payment is for</option>'+listingOptions+'</select></label>';
  const emptyNote=mine.length?"":"<small class=\"demo-note\">No listing is required for account-level services.</small>";
  const listingControls=paymentType==="badge"?"":listingField+emptyNote;
  const serviceOptions=paymentType==="lifetime"?'<option value="lifetime_listing">Lifetime Listing — one-time ₦8,150</option>':paymentType==="featured"?'<option value="featured_7">Featured listing — 7 days · ₦1,150</option><option value="featured_14">Featured listing — 14 days · ₦2,150</option><option value="featured_30">Featured listing — 1 month · ₦4,150</option><option value="lifetime_listing">Lifetime Listing — one-time ₦8,150</option>':paymentType==="badge"?'<option value="verification">Seller verification — ₦5,000</option><option value="pro">Professional seller — ₦10,000 (30 days)</option><option value="verified_pro">Verified Professional Seller — ₦250,000 (Permanent)</option>':'<option value="featured_7">Featured listing — 7 days · ₦1,150</option><option value="featured_14">Featured listing — 14 days · ₦2,150</option><option value="featured_30">Featured listing — 1 month · ₦4,150</option><option value="lifetime_listing">Lifetime Listing — one-time ₦8,150</option><option value="verification">Seller verification — ₦5,000</option><option value="pro">Professional seller — ₦10,000 (30 days)</option><option value="verified_pro">Verified Professional Seller — ₦250,000 (Permanent)</option>';
  $('#modalRoot').innerHTML='<div class="modal-backdrop"><div class="modal"><button class="modal-close" data-close>×</button><span class="eyebrow">Secure payment</span><h2>Pay for a HarvestHome service</h2><p>Payments are processed by Paystack. Your Paystack secret key stays in the Supabase Edge Function.</p><form id="paymentForm"><label>Email<input name="email" type="email" value="'+esc(u.email)+'" required></label><label>Choose what you want to pay for<select name="service">'+serviceOptions+'</select></label>'+listingControls+'<button class="primary-btn full">Continue to Paystack</button></form><small class="demo-note">Free publication is separate from paid options. Lifetime Listing costs ₦8,150 once, with no recurring renewal and annual policy review. Featured options are 7 days ₦1,150, 14 days ₦2,150 or 1 month ₦4,150. After payment, HarvestHome records the amount, listing and Paystack reference.</small></div></div>';
  $('[data-close]')?.addEventListener('click',close);$('#paymentForm')?.addEventListener('submit',paymentSubmit);$('#paymentForm select[name="service"]')?.addEventListener('change',e=>{const f=$('#paymentListingField'),s=$('#paymentForm select[name="listing_id"]');if(e.target.value.startsWith('featured')||e.target.value==='lifetime_listing'){if(f)f.style.display='';if(s){s.disabled=!mine.length;s.required=true}}else{if(f)f.style.display='none';if(s){s.disabled=true;s.required=false}}});
}
async function paymentSubmit(e){
  e.preventDefault();const d=Object.fromEntries(new FormData(e.target));const amounts={featured:115000,featured_7:115000,featured_14:215000,featured_30:415000,lifetime_listing:815000,verification:500000,pro:1000000,verified_pro:25000000};
  if(!sb){toast("Connect Supabase first.",true);return}
  if((d.service.startsWith('featured')||d.service==='lifetime_listing')&&!d.listing_id){toast("Select the exact listing this payment is for.",true);return}
  try{
    const {data,error}=await sb.functions.invoke('paystack-initialize',{body:{amount:amounts[d.service],service:d.service,listing_id:(d.service.startsWith('featured')||d.service==='lifetime_listing')?d.listing_id:null,currency:'NGN',callback_url:location.origin+'/payment-success.html'}});
    if(error){let detail=error.message||'Payment initialization failed';try{if(error.context?.json)detail=(await error.context.json()).error||detail}catch{}throw new Error(detail)}
    if(!data?.authorization_url)throw new Error(data?.error||'Payment service unavailable');
    location.href=data.authorization_url
  }catch(err){toast(err.message||'Payment setup is not connected yet.',true)}
}
function bind(){
if(passwordRecoveryPending){
  $("#resetForm")?.addEventListener("submit",resetSubmit);
  queryAll("[data-toggle-password]").forEach(btn=>{btn.addEventListener("mousedown",e=>e.preventDefault());btn.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();togglePasswordVisibility(btn)})});
  return;
}
if(state.view==="marketplace")loadHomepageNews();
bindAppearancePreference();
if(state.dashboardTab==="sellerReviews"&&["Admin","Moderator"].includes(user()?.role))loadSellerReviewModerationQueue();
const homiLauncher=$("#homiLauncher"),homiPanel=$("#homiPanel");
if(homiLauncher){
  let homiDragged=false,homiPointer=null,homiStartX=0,homiStartY=0,homiLeft=0,homiTop=0;
  try{const saved=JSON.parse(localStorage.getItem("hh_homi_position")||"null");if(saved&&Number.isFinite(saved.left)&&Number.isFinite(saved.top)){homiLauncher.style.left=Math.max(8,Math.min(innerWidth-homiLauncher.offsetWidth-8,saved.left))+"px";homiLauncher.style.top=Math.max(8,Math.min(innerHeight-homiLauncher.offsetHeight-8,saved.top))+"px";homiLauncher.style.right="auto";homiLauncher.style.bottom="auto"}}catch{}
  homiLauncher.addEventListener("pointerdown",e=>{if(e.pointerType==="mouse"&&e.button!==0)return;homiPointer=e.pointerId;homiDragged=false;const r=homiLauncher.getBoundingClientRect();homiStartX=e.clientX;homiStartY=e.clientY;homiLeft=r.left;homiTop=r.top;try{homiLauncher.setPointerCapture(e.pointerId)}catch{}});
  homiLauncher.addEventListener("pointermove",e=>{if(homiPointer!==e.pointerId)return;const dx=e.clientX-homiStartX,dy=e.clientY-homiStartY;if(Math.abs(dx)+Math.abs(dy)>7)homiDragged=true;if(!homiDragged)return;const left=Math.max(8,Math.min(innerWidth-homiLauncher.offsetWidth-8,homiLeft+dx));const top=Math.max(8,Math.min(innerHeight-homiLauncher.offsetHeight-8,homiTop+dy));homiLauncher.style.left=left+"px";homiLauncher.style.top=top+"px";homiLauncher.style.right="auto";homiLauncher.style.bottom="auto"});
  homiLauncher.addEventListener("pointerup",e=>{if(homiPointer!==e.pointerId)return;homiPointer=null;if(homiDragged){try{localStorage.setItem("hh_homi_position",JSON.stringify({left:parseFloat(homiLauncher.style.left),top:parseFloat(homiLauncher.style.top)}))}catch{}setTimeout(()=>{homiDragged=false},80)}});
  homiLauncher.addEventListener("click",()=>{if(homiDragged){homiDragged=false;return}if(!homiPanel)return;homiPanel.hidden=false;homiLauncher.setAttribute("aria-expanded","true");const r=homiLauncher.getBoundingClientRect(),gap=10,panelW=Math.min(390,innerWidth-16),panelH=Math.min(590,innerHeight-24);homiPanel.style.width=panelW+"px";homiPanel.style.height=panelH+"px";homiPanel.style.left=Math.max(8,Math.min(innerWidth-panelW-8,r.left+r.width-panelW))+"px";homiPanel.style.right="auto";homiPanel.style.top=(r.top-panelH-gap>=8?r.top-panelH-gap:Math.max(8,Math.min(innerHeight-panelH-8,r.bottom+gap)))+"px";homiPanel.style.bottom="auto";$("#homiInput")?.focus()});
}
$("#homiClose")?.addEventListener("click",()=>{if(homiPanel)homiPanel.hidden=true;homiLauncher?.setAttribute("aria-expanded","false")});$("#homiForm")?.addEventListener("submit",e=>{e.preventDefault();const input=$("#homiInput");const question=String(input?.value||"").trim();if(!question)return;homiAddMessage(question,"user");if(input)input.value="";setTimeout(()=>homiAddMessage(homiReply(question),"bot"),120)});queryAll("[data-homi-quick]").forEach(btn=>btn.addEventListener("click",()=>{const q=btn.dataset.homiQuick||"";homiAddMessage(q,"user");setTimeout(()=>homiAddMessage(homiReply(q),"bot"),120)}));queryAll("[data-menu-toggle]").forEach(btn=>btn.addEventListener("click",e=>{e.stopPropagation();const menu=$("#siteMenu");if(!menu)return;const opening=menu.hidden;menu.hidden=!opening;btn.setAttribute("aria-expanded",String(opening));btn.setAttribute("aria-label",opening?"Close website menu":"Open website menu")}));queryAll("[data-menu-close]").forEach(link=>link.addEventListener("click",()=>{const menu=$("#siteMenu"),toggle=$("[data-menu-toggle]");if(menu)menu.hidden=true;if(toggle){toggle.setAttribute("aria-expanded","false");toggle.setAttribute("aria-label","Open website menu")}}));queryAll("[data-a]").forEach(e=>e.onclick=()=>act(e.dataset.a));queryAll("[data-terms]").forEach(e=>e.onclick=termsModal);queryAll("[data-privacy]").forEach(e=>e.onclick=privacyModal);queryAll("[data-content-policy]").forEach(e=>e.onclick=contentPolicyModal);queryAll("[data-pay-listing]").forEach(e=>e.onclick=()=>paymentModal(e.dataset.payListing));queryAll("[data-scroll]").forEach(e=>e.onclick=()=>document.getElementById(e.dataset.scroll)?.scrollIntoView({behavior:"smooth"}));
$("#countryTop")?.addEventListener("change",e=>switchCountry(e.target.value));$("#profilePhotoInput")?.addEventListener("change",e=>uploadProfilePhoto(e.target.files[0]));$("#profileForm")?.addEventListener("submit",saveProfile);$("#countryFilter")?.addEventListener("change",e=>switchCountry(e.target.value));$("#locationFilter")?.addEventListener("change",e=>{state.location=e.target.value;render()});$("#categoryFilter")?.addEventListener("change",e=>{state.category=e.target.value;render()});$("#modeFilter")?.addEventListener("change",e=>{state.mode=e.target.value;render()});$("#sortFilter")?.addEventListener("change",e=>{state.sort=e.target.value;render()});$("#priceMinFilter")?.addEventListener("change",e=>{state.priceMin=e.target.value;render()});$("#priceMaxFilter")?.addEventListener("change",e=>{state.priceMax=e.target.value;render()});
$("#searchInput")?.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();state.search=e.target.value;render();scrollToMarketplaceResults()}});queryAll("[data-cat]").forEach(e=>e.onclick=()=>{state.category=e.dataset.cat;render();scrollToMarketplaceResults()});queryAll("[data-view-listing]").forEach(e=>recordListingView(e.dataset.viewListing));queryAll("[data-view-details]").forEach(e=>e.addEventListener("click",x=>{x.preventDefault();x.stopPropagation();openListingDetails(e.dataset.viewDetails)}));queryAll("[data-featured-readmore]").forEach(btn=>btn.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();const wrap=btn.closest(".listing-description-wrap"),description=wrap?.querySelector(".featured-description");if(!description)return;const expanded=btn.getAttribute("aria-expanded")==="true";if(expanded){description.style.setProperty("display","block","important");description.style.setProperty("max-height","4.35em","important");description.style.setProperty("overflow","hidden","important");}else{description.style.setProperty("display","block","important");description.style.setProperty("max-height","none","important");description.style.setProperty("overflow","visible","important");}btn.setAttribute("aria-expanded",String(!expanded));btn.textContent=expanded?"Read more":"Read less"}));queryAll("[data-media-open]").forEach(e=>e.addEventListener("click",x=>{x.preventDefault();x.stopPropagation();x.stopImmediatePropagation();openListingMediaViewer(e.dataset.mediaOpen,Number(e.dataset.mediaIndex||0))}));queryAll("[data-country]").forEach(e=>e.onclick=()=>switchCountry(e.dataset.country));queryAll("[data-fav]").forEach(e=>e.onclick=x=>{x.stopPropagation();fav(e.dataset.fav)});queryAll("[data-contact]").forEach(e=>e.onclick=()=>contact(e.dataset.contact));queryAll("[data-recommend]").forEach(e=>e.onclick=()=>recommendSeller(e.dataset.recommend));queryAll("[data-seller-reviews]").forEach(e=>e.onclick=()=>openSellerReviews(e.dataset.sellerReviews,e.dataset.sellerName||"HarvestHome Seller"));queryAll("[data-share-social]").forEach(e=>e.onclick=x=>{x.stopPropagation();shareListingSocial(e.dataset.shareSocial)});
queryAll("[data-report-listing]").forEach(e=>e.onclick=x=>{x.stopPropagation();reportListing(e.dataset.reportListing)});
queryAll("[data-resubmit-docs]").forEach(e=>e.onclick=x=>{x.stopPropagation();resubmitListingDocuments(e.dataset.resubmitDocs)});
queryAll("[data-compliance-doc-view]").forEach(e=>e.onclick=()=>openComplianceDocument(e.dataset.complianceDocView));
queryAll("[data-compliance-review]").forEach(e=>e.onclick=()=>{const [action,id]=e.dataset.complianceReview.split(":");reviewComplianceDocument(id,action)});
queryAll("[data-fraud-review]").forEach(e=>e.onclick=()=>{const [status,id]=e.dataset.fraudReview.split(":");reviewFraudReport(id,status)});queryAll("[data-tab]").forEach(e=>e.onclick=()=>{state.dashboardTab=e.dataset.tab;const url=new URL(window.location.href);if(state.view==="dashboard"&&state.dashboardTab==="moderation")url.searchParams.set("workspace","moderation");else url.searchParams.delete("workspace");history.replaceState(null,"",url.pathname+url.search+url.hash);document.body.classList.remove("dashboard-menu-open");render()});queryAll("[data-dashboard-menu]").forEach(e=>e.onclick=()=>{const open=e.dataset.dashboardMenu==="open";const layout=$(".dashboard-layout"),trigger=$(".dashboard-menu-trigger"),backdrop=$(".dashboard-nav-backdrop");if(layout)layout.classList.toggle("mobile-nav-open",open);if(backdrop)backdrop.classList.toggle("is-visible",open);if(trigger)trigger.setAttribute("aria-expanded",String(open));document.body.classList.toggle("dashboard-menu-open",open)});queryAll("[data-share-listing]").forEach(e=>e.onclick=x=>{x.stopPropagation();shareListingSocial(e.dataset.shareListing)});queryAll("[data-notification]").forEach(e=>e.onclick=()=>markNotificationRead(e.dataset.notification));queryAll("[data-delete-notification]").forEach(e=>e.onclick=x=>{x.stopPropagation();deleteNotification(e.dataset.deleteNotification)});queryAll("[data-del]").forEach(e=>e.onclick=()=>del(e.dataset.del));queryAll("[data-mark-sold]").forEach(e=>e.onclick=()=>markListingSold(e.dataset.markSold));queryAll("[data-edit-price]").forEach(e=>e.onclick=()=>editListingPrice(e.dataset.editPrice));queryAll("[data-renew-free]").forEach(e=>e.onclick=()=>renewFreeListing(e.dataset.renewFree));queryAll("[data-feature-payment]").forEach(e=>e.onclick=()=>{const listing=json(KEYS.sellerListings,[]).find(x=>String(x.id)===String(e.dataset.featurePayment));if(listing&&!["not_required","approved"].includes(String(listing.compliance_status||"not_required"))){toast("This listing needs document approval before it can be featured. Please complete the document review first.",true);return}paymentModal(e.dataset.featurePayment,"featured")});queryAll("[data-lifetime-upgrade]").forEach(e=>e.onclick=()=>paymentModal(e.dataset.lifetimeUpgrade,"lifetime"));queryAll("[data-admin-phone-toggle]").forEach(e=>e.onclick=()=>{const value=document.querySelector('[data-admin-phone-value="'+CSS.escape(e.dataset.adminPhoneToggle)+'"]');if(!value)return;const show=value.hidden;value.hidden=!show;e.textContent=show?"Hide":"View"});queryAll("[data-mod]").forEach(e=>e.onclick=()=>moderate(e.dataset.mod));queryAll("[data-ad-request]").forEach(e=>{const [status,id]=e.dataset.adRequest.split(":");e.onclick=()=>reviewAdvertisingRequest(id,status)});queryAll("[data-ad-copy-id]").forEach(e=>e.onclick=()=>copyAdvertisingCampaignId(e.dataset.adCopyId,e));queryAll("[data-ad-click]").forEach(e=>e.addEventListener("click",()=>recordAdvertisingEvent(e.dataset.adClick,"click")));$("#advertisingCampaignForm")?.addEventListener("submit",createAdvertisingCampaign);recordAdvertisingImpressions();queryAll("[data-feature]").forEach(e=>e.onclick=()=>featureListing(e.dataset.feature));queryAll("[data-verify-review]").forEach(e=>{const [decision,id]=e.dataset.verifyReview.split(":");e.onclick=()=>reviewVerification(id,decision)});queryAll("[data-link-payment]").forEach(e=>e.onclick=()=>linkSuccessfulPayment(e.dataset.linkPayment));queryAll("[data-refresh-payments]").forEach(e=>e.onclick=async()=>{e.disabled=true;e.textContent="Refreshing…";await syncPayments();render()});$("#sellerTransactionSearch")?.addEventListener("input",e=>{state.transactionFilterSeller.search=e.target.value;render()});$("#sellerTransactionStatus")?.addEventListener("change",e=>{state.transactionFilterSeller.status=e.target.value;render()});$("#sellerTransactionRange")?.addEventListener("change",e=>{state.transactionFilterSeller.range=e.target.value;render()});$("#adminTransactionSearch")?.addEventListener("input",e=>{state.transactionFilterAdmin.search=e.target.value;render()});$("#adminTransactionService")?.addEventListener("change",e=>{state.transactionFilterAdmin.service=e.target.value;render()});$("#adminTransactionStatus")?.addEventListener("change",e=>{state.transactionFilterAdmin.status=e.target.value;render()});$("#adminTransactionRange")?.addEventListener("change",e=>{state.transactionFilterAdmin.range=e.target.value;render()});queryAll("[data-clear-transactions]").forEach(e=>e.onclick=()=>{if(e.dataset.clearTransactions==="seller"){state.transactionFilterSeller={status:"all",range:"all",search:""}}else{state.transactionFilterAdmin={status:"all",range:"all",search:"",service:"all"}}render()});queryAll("[data-hide-payment-history]").forEach(e=>e.onclick=()=>{const key=e.dataset.hidePaymentHistory;if(["featured","badges","other"].includes(key)){state.paymentHistoryHiddenSeller=state.paymentHistoryHiddenSeller||{featured:false,badges:false,other:false};state.paymentHistoryHiddenSeller[key]=true;render()}});queryAll("[data-show-payment-history]").forEach(e=>e.onclick=()=>{const key=e.dataset.showPaymentHistory;if(["featured","badges","other"].includes(key)){state.paymentHistoryHiddenSeller=state.paymentHistoryHiddenSeller||{featured:false,badges:false,other:false};state.paymentHistoryHiddenSeller[key]=false;render()}})
}

function homiAddMessage(message,role){const box=$("#homiMessages");if(!box)return;const bubble=document.createElement("div");bubble.className="homi-bubble "+(role==="user"?"homi-user":"homi-bot");bubble.textContent=String(message);box.appendChild(bubble);box.scrollTop=box.scrollHeight}
function homiReply(question){
  const original=String(question||"").trim(),q=original.toLowerCase().replace(/[’']/g,"'");
  const has=(re)=>re.test(q);
  if(!original)return "Tell me what you need help with, and I’ll guide you step by step.";
  if(has(/\b(hello|hi|hey|good morning|good afternoon|good evening|how are you)\b/))return "Hello, welcome to HarvestHome! 🧡💚 I’m here to help with property, land, products, farm produce, listing steps, payments, and safer transactions. What would you like to do today?";
  if(has(/\b(thank you|thanks|thank u|appreciate)\b/))return "You’re very welcome! 🧡💚 I’m glad to help. What else would you like to know about HarvestHome?";
  if(has(/\b(what is harvesthome|about harvesthome|what do you do|purpose|mission)\b/))return "HarvestHome is a marketplace designed to help people discover property, land, products, and farm produce opportunities. Buyers can explore listings and contact sellers; sellers can present their offers to a wider audience. Always confirm the listing details directly before making a decision.";
  if(has(/\b(scam|safe|safety|fraud|fake|genuine|trust|verify seller|trusted seller)\b/))return "🛡️ Buyer safety checklist:\\n1. Speak with the seller and verify their identity.\\n2. Inspect the property or product in person where possible.\\n3. For land or houses, have a qualified independent professional check ownership, title, survey, planning, encumbrances, and any required local approvals.\\n4. Do not rely on screenshots or promises alone.\\n5. Avoid pressure to pay before checks are complete.\\n6. Never share your password, card PIN, or one-time code.\\nReport suspicious activity to support@harvesthome.ng.";
  if(has(/\b(land title|certificate of occupancy|\bc of o\b|deed|survey plan|encumbrance|verify land|land document|property document|title document|omo onile)\b/))return "For land or property, don’t treat a listing or badge as proof of legal ownership. Ask for the seller’s identity and copies of relevant title and survey documents, then have a qualified property lawyer and licensed surveyor independently verify them with the appropriate state land registry and authorities. Check for disputes, mortgages, acquisition, boundaries, access, and planning restrictions before paying. Requirements differ by location.";
  if(has(/\b(buy|buying|buyer|purchase|purchase process|how to buy)\b/))return "To explore a purchase: search by category and location, open a listing, read its description and terms, compare options, and contact the seller to ask questions and arrange an inspection. Verify identity, ownership, condition, and total costs independently. HarvestHome listings are offers to investigate—not a guarantee of quality or legal title. Do not pay until you’re satisfied with your checks.";
  if(has(/\b(rent|rental|renting|lease|tenant|house to let|room|apartment)\b/))return "To find a rental: choose Houses, set your country/location and any budget filters, then open promising listings and confirm rent, deposit, service charges, lease length, utilities, viewing arrangements, and move-in date with the landlord or authorized agent. Inspect the property and verify the person’s authority before paying. Never pay solely because someone sends photos.";
  if(has(/\b(sell|seller|publish|post|upload|create listing|new listing|list my|how do i list)\b/))return "🛍️ To publish a listing:\\n1. Sign in or create your HarvestHome account.\\n2. Choose the option to create a listing.\\n3. Select the correct category and sale/lease option.\\n4. Add an honest title, clear description, accurate location and price, and photos you have permission to use.\\n5. Review every detail and follow the on-screen publishing steps.\\nFree listings are intended to remain visible for 48 hours under the current rule; check the countdown in My Listings. Paid features are optional—confirm the displayed price and duration before payment.";
  if(has(/\b(feature|featured|promot|boost|paid listing|listing price|price of feature|advertis my listing)\b/))return "⭐ HarvestHome’s published featured-listing options are 7 days for ₦1,150, 14 days for ₦2,150, and 1 month for ₦4,150. Confirm the option shown at checkout before paying. Use only the official HarvestHome payment flow, wait for the payment confirmation, and keep your receipt/reference. Never share secret payment credentials. If charged without an updated feature, email support@harvesthome.ng with the reference—do not send your PIN or password.";
  if(has(/\b(verified seller|professional seller|verification badge|blue tick|verified badge|seller verification)\b/))return "A badge or profile label should not replace your own checks. If you’re applying for seller verification, follow the official options shown in your HarvestHome account and provide only requested information through the site. The permanent Verified Professional Seller option has previously been listed at ₦250,000; carefully confirm the current displayed terms before making any payment. Contact support if anything looks unclear.";
  if(has(/\b(contact|chat|message|phone number|reach seller|talk to seller|seller contact)\b/))return "Open the listing and use its available contact or chat option. Ask focused questions, request additional evidence where appropriate, and keep the conversation respectful. Do not send passwords, one-time codes, or card PINs. For your safety, verify the seller independently before making commitments.";
  if(has(/\b(payment|paystack|paid|charged|transaction|receipt|reference|refund|failed payment|payment failed|money deducted)\b/))return "For a HarvestHome payment issue, first check the payment status and keep your transaction reference. Don’t pay a second time until you’ve checked whether the first payment succeeded. Contact support@harvesthome.ng with the reference, amount, date, and a short explanation. Never email your password, card PIN, full card details, or one-time code. Homi cannot view your private transaction or issue a refund directly.";
  if(has(/\b(account|login|log in|sign in|register|sign up|password|forgot password|reset password|email confirmation)\b/))return "For account help, use the Login or Create Account option on HarvestHome. If you forgot your password, use the Forgot password link and follow the email instructions. Check spam/junk if a message doesn’t arrive. Use the official website and never share your password or reset link with anyone. If it still fails, email support@harvesthome.ng and describe the error without sending your password.";
  if(has(/\b(airtime|data bundle|mobile data|vtpass|electricity bill|tv subscription)\b/))return "For airtime, data, or other digital services, only trust options that are actually displayed and enabled on the official HarvestHome site. Check the network, phone number, plan, amount, and confirmation carefully before purchase. If a service is not visible or enabled, don’t assume it is live. Keep the transaction reference and contact support if a payment or delivery fails.";
  if(has(/\b(farm produce|food|crop|maize|cassava|yam|poultry|livestock|agricultural|farm product)\b/))return "For farm produce, choose the Farm Produce category and filter by your market/location. Ask about quantity, grade, harvest date, packaging, delivery or pickup, transport cost, payment terms, and availability. If buying in bulk, request a sample or inspection and agree on quality and quantity in writing before paying.";
  if(has(/\b(product|equipment|tractor|machine|tools|machinery|item for sale)\b/))return "For products or equipment, browse the relevant category, compare condition and specifications, and ask the seller about proof of ownership, defects, warranty, accessories, delivery, and return terms. Inspect or test expensive equipment before payment whenever possible.";
  if(has(/\b(international|country|ghana|kenya|nigeria|canada|united kingdom|\buk\b|\bus\b|currency|outside nigeria)\b/))return "Use the country selector and marketplace filters to explore the markets currently available on HarvestHome. Before committing across borders, confirm the seller’s location, currency, delivery, taxes or duties, payment options, and local legal requirements. Availability and services can vary by country.";
  if(has(/\b(advertise|business advert|business advertising|promote my business|sponsor|spotlight)\b/))return "Businesses interested in advertising should use the official HarvestHome advertising/contact route shown on the website. Provide accurate business details and a working destination link, and wait for confirmation of terms before paying. Homi cannot approve campaigns or guarantee placement.";
  if(has(/\b(report|complaint|moderator|moderation|remove listing|fraud report|support email|customer service|human agent)\b/))return "For a complaint or listing report, save the listing link, seller details, relevant messages, and any payment reference. Contact support@harvesthome.ng with a clear summary. Do not include passwords, PINs, or one-time codes. I can guide you, but I cannot access private accounts, investigate a transaction, or make moderation decisions from this chat.";
  if(has(/\b(house|home|property|land|find|search|looking for)\b/)){
    const category=/\bland\b/.test(q)?"Land":/\b(house|home|rent|rental|property)\b/.test(q)?"Houses":/\b(farm|produce|maize|cassava|yam)\b/.test(q)?"Farm Produce":/\b(equipment|tractor|machine)\b/.test(q)?"Equipment":/\b(product|goods|items)\b/.test(q)?"Products":"All categories";
    const searchText=original.replace(/\b(please|can you|could you|help me|i want to|i am looking for|i'm looking for|looking for|find|search for|show me|i need|on harvesthome|in harvesthome)\b/gi," ").replace(/\s+/g," ").trim();
    state.search=searchText;state.view="marketplace";state.category=category;state.location="All locations";state.mode="All";state.priceMin="";state.priceMax="";render();
    return "I’ve opened the marketplace and set the category to "+category+". I’ve put your search words into the search box where possible. Review the results, choose your country and location, and adjust filters. If nothing appears, try fewer keywords or broaden the location. Please verify each listing and seller before committing.";
  }
  if(has(/\b(news|headline|current affairs|breaking news|latest news|world news|international news|african news|politics|election|government policy|policy update)\b/))return "📰 I can help explain news topics and how developments may affect buyers, sellers, farmers and businesses. For current headlines, open HarvestHome’s News & Insights section and check each article’s publication date and original source. I do not currently have a live news feed in this chat, so I must not invent breaking news or claim an old story is current. For important decisions, compare multiple reputable sources and check official announcements.";
  if(has(/\b(business|entrepreneur|startup|small business|marketing|customer service|business plan|cac|register a business|export|import|trade|funding|loan)\b/))return "💼 Business basics: identify a real customer need, research competitors and costs, price with all expenses included, keep clear records, separate business and personal money, and explain your terms before taking payment. In Nigeria, check current registration, tax, licensing and export requirements with the relevant official authorities or a qualified adviser. Be cautious of anyone promising guaranteed grants, loans or investment returns.";
  if(has(/\b(farming|farmer|planting|soil|fertilizer|pest|irrigation|harvest|storage|post harvest|livestock|poultry|fish farming|agriculture|agricultural advice)\b/))return "🌾 Agriculture guidance: choose crops or livestock suited to your climate, soil, water, market and available capital. Use quality seed or healthy stock, follow locally recommended spacing and feeding, monitor pests and disease, keep farm records, and plan storage and transport before harvest. Ask your local agricultural extension service or veterinary professional for location-specific treatment advice; observe product labels and food-safety rules. On HarvestHome, confirm produce grade, quantity, harvest date, packaging and delivery terms with the seller.";
  if(has(/\b(technology|computer|internet|cybersecurity|online safety|website|software|artificial intelligence|\bai\b|phone|smartphone|digital skills)\b/))return "💻 Technology and digital safety: keep your phone and apps updated, use unique passwords and two-step verification where available, install apps from trusted stores, and never share one-time codes or banking PINs. AI tools can make mistakes, so verify important facts, dates, prices and legal or medical guidance with reliable primary sources.";
  if(has(/\b(education|study|school|learning|career|job|cv|resume|interview|scholarship|course)\b/))return "📚 Learning and career guidance: define the skill or qualification you need, compare credible courses, practise with real projects, and keep evidence of your work. For jobs and scholarships, verify the organisation and application address independently; legitimate opportunities should not require you to disclose banking PINs or pay suspicious release fees.";
  if(has(/\b(travel|visa|passport|flight|hotel|immigration|border|customs|relocation)\b/))return "✈️ Travel guidance: check passport validity, visa and entry rules, health requirements, baggage limits, transport and accommodation directly with the relevant government authority and service provider before booking. Rules can change, so confirm the latest official information for your nationality and destination. Never rely on an old social-media post as proof of entry permission.";
  if(has(/\b(environment|climate change|weather|flood|drought|sustainability|renewable energy)\b/))return "🌍 Environmental guidance: protect soil and water, reduce avoidable waste, store chemicals safely, and prepare for local risks such as flooding, heat or drought. Weather forecasts and emergency alerts are time-sensitive; check your national meteorological agency and local emergency authorities for current information.";
  if(has(/\b(health|medical|medicine|symptom|diagnosis|treatment)\b/))return "For health questions, I can share general educational information, but I cannot diagnose or replace a qualified health professional. For urgent or severe symptoms, seek medical care promptly. Check medicine instructions with a pharmacist or clinician and use trusted health authorities for current guidance.";
  if(has(/\b(help|what can you do|support|contact|how do i use|how to use)\b/))return "I can guide you through HarvestHome buying, renting, land checks, selling, featured listings, accounts, payments, advertising, partnerships and safety. I can also explain general topics in agriculture, business, technology, education, travel and news literacy. For current headlines, use News & Insights and verify dates and sources; this chat does not yet have a live news feed. Try asking a full question such as “How do I check land documents?” or “How can I store maize safely?” For private account or transaction issues, email support@harvesthome.ng.";
  return "I want to help you properly. I can guide you through HarvestHome and explain property, agriculture, business, technology, education, travel, environmental topics and how to assess news. For current headlines or changing prices and rules, check dated articles and reliable official sources: I do not currently have a live news feed in this chat and will not invent updates. Tell me a little more about what you need, or email support@harvesthome.ng for account-specific help. I’m a guided assistant, not a live ChatGPT-style AI.";
}
function switchCountry(c){state.country=c;state.location="All locations";state.category="All categories";localStorage.setItem(KEYS.country,c);render()}
function scrollToMarketplaceResults(){
  // Wait until the marketplace has been redrawn so the results section is in the DOM.
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const results=document.querySelector(".listings-section");
    if(!results)return;
    const header=document.querySelector(".site-header");
    const headerOffset=header?header.getBoundingClientRect().height:0;
    const targetY=window.scrollY+results.getBoundingClientRect().top-headerOffset-12;
    window.scrollTo({top:Math.max(0,targetY),behavior:"smooth"});
  }));
}
async function act(a){if(a==="home"){const params=new URLSearchParams(window.location.search);if(params.has("listing")||params.get("shared")==="listing"){state.sharedListing=null;state.sharedListingChecked=false;const cleanUrl=new URL(window.location.href);["listing","shared","preview","share_version"].forEach(key=>cleanUrl.searchParams.delete(key));history.replaceState(null,"",cleanUrl.pathname+cleanUrl.search+cleanUrl.hash)}state.view="marketplace";render();scrollTo(0,0)}if(a==="login")auth("login");if(a==="signup")auth("signup");if(a==="logout"){if(sb) await sb.auth.signOut();localStorage.removeItem(KEYS.session);authUser=null;authProfile=null;state.newsroomAccess=false;state.view="marketplace";render();toast("Logged out.")}if(a==="dashboard"){state.view="dashboard";render()}if(a==="notifications"){state.view="dashboard";state.dashboardTab="notifications";render()}if(a==="admin"){state.view="dashboard";state.dashboardTab="moderation";const url=new URL(window.location.href);url.searchParams.set("workspace","moderation");history.replaceState(null,"",url.pathname+url.search+url.hash);render()}if(a==="partnershipAdmin"){window.location.href="/partnership-admin.html";return}if(a==="search"){state.search=$("#searchInput")?.value||"";render();scrollToMarketplaceResults()}if(a==="clear"){state.search="";state.location="All locations";state.category="All categories";state.mode="All";state.sort="featured";state.priceMin="";state.priceMax="";render()}if(a==="newListing")listingModal();if(a==="pay")paymentModal();if(a==="payFeature")paymentModal("","featured");if(a==="payBadge")paymentModal("","badge");if(a==="markAllNotifications")markAllNotificationsRead();if(a==="clearAllNotifications")clearAllNotifications();if(a==="sellerClearTransactions"){state.transactionFilterSeller={status:"all",range:"all",search:""};render()}if(a==="adminClearTransactions"){state.transactionFilterAdmin={status:"all",range:"all",search:""};render()}}
function auth(mode){state.authMode=mode;$("#modalRoot").innerHTML=`<div class="modal-backdrop"><div class="modal"><button class="modal-close" data-close>×</button><span class="eyebrow">${mode==="login"?"Account login":"Join HarvestHome"}</span><h2>${mode==="login"?"Welcome back":"Create your account"}</h2><p>Use your HarvestHome account.</p><form id="authForm">${mode==="signup"?`<div style="background:#edf8ef;border:2px solid #1f7a3b;border-radius:12px;padding:14px 12px;margin:0 0 14px;text-align:center"><div style="font-size:28px">📧</div><p style="font-weight:900;font-size:clamp(17px,4.5vw,21px);line-height:1.3;color:#174d28;margin:4px 0">CHECK YOUR EMAIL TO FINISH SIGNING UP</p><p style="font-size:14px;line-height:1.45;margin:4px 0 0">After you create your account, check your inbox and tap the confirmation link. Then return here to log in.</p></div><label>Full name<input name="name" required></label>`:""}<label>Email<input name="email" type="email" required></label><label>Password<div style="position:relative"><input id="authPassword" name="password" type="password" minlength="6" required style="padding-right:46px"><button type="button" class="password-toggle" data-toggle-password="authPassword" aria-label="Show password" title="Show password" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);z-index:5;border:0;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:4px;touch-action:manipulation">👁️</button></div></label>${mode==="signup"?`<fieldset class="signup-role-choice" style="border:0;padding:0;margin:0 0 14px;min-width:0"><legend style="font-weight:850;margin-bottom:7px;color:#173f27">What would you like to do on HarvestHome? <span style="color:#b42318">*</span></legend><p style="font-size:13px;line-height:1.45;color:#58665c;margin:0 0 10px">Please choose one before creating your account. Neither option is selected automatically.</p><label style="display:flex;gap:10px;align-items:flex-start;border:2px solid #cbd8ce;border-radius:12px;padding:12px;margin:0 0 8px;cursor:pointer"><input type="radio" name="role" value="Buyer" required style="margin-top:4px;accent-color:#176b3b;flex:0 0 auto"><span><strong style="display:block;color:#174d28">🛍️ I am a Buyer</strong><small style="display:block;line-height:1.45;color:#58665c">I want to find houses, land, farm produce, and products.</small></span></label><label style="display:flex;gap:10px;align-items:flex-start;border:2px solid #cbd8ce;border-radius:12px;padding:12px;margin:0;cursor:pointer"><input type="radio" name="role" value="Seller" required style="margin-top:4px;accent-color:#176b3b;flex:0 0 auto"><span><strong style="display:block;color:#174d28">🏡 I am a Seller / Agent</strong><small style="display:block;line-height:1.45;color:#58665c">I want to publish listings and connect with buyers.</small></span></label><p style="font-size:12px;color:#58665c;margin:8px 0 0">You can create an account only after selecting Buyer or Seller / Agent.</p></fieldset><label class="terms-check"><input name="age18" type="checkbox" required> I confirm that I am 18 years of age or older.</label><label class="terms-check"><input name="terms" type="checkbox" required> I agree to the <button type="button" class="link-btn" data-terms>HarvestHome Terms & Conditions</button> and acknowledge the <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</label>`:""}<button class="primary-btn full"> ${mode==="login"?"Login":"Create account"} </button></form>${mode==="login"?`<button class="link-btn" id="forgot">Forgot password?</button>`:""}<small class="demo-note">Your account is secured by Supabase Auth.</small></div></div>`;bindModal()}
function bindModal(){$("[data-close]")?.addEventListener("click",close);$("#authForm")?.addEventListener("submit",authSubmit);$("#forgot")?.addEventListener("click",showForgot);$("#listingForm")?.addEventListener("submit",listingSubmit);queryAll("[data-toggle-password]").forEach(btn=>{btn.addEventListener("mousedown",e=>e.preventDefault());btn.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();togglePasswordVisibility(btn)})})}
function togglePasswordVisibility(btn){const input=$("#"+btn.dataset.togglePassword);if(!input)return;const showing=input.type==="text";input.type=showing?"password":"text";btn.setAttribute("aria-label",showing?"Show password":"Hide password");btn.setAttribute("title",showing?"Show password":"Hide password");btn.textContent=showing?"👁️":"🙈"}
function showForgot(){close();$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal"><button class="modal-close" data-close>×</button><span class="eyebrow">Account recovery</span><h2>Reset your password</h2><p>Enter your email and Supabase will send a secure password-reset link.</p><form id="forgotForm"><label>Email<input name="email" type="email" required autocomplete="email"></label><button class="primary-btn full">Send reset link</button></form><small class="demo-note">Check your inbox and spam folder. The link returns to HarvestHome.</small></div></div>`;$('[data-close]')?.addEventListener('click',close);$('#forgotForm')?.addEventListener('submit',forgotSubmit)}
async function forgotSubmit(e){
  e.preventDefault();
  const email=String(new FormData(e.target).get('email')||'').toLowerCase().trim();
  if(!sb){toast('Add your Supabase settings in Config.js first.',true);return}
  try{
    const base=(C.PUBLIC_APP_URL||location.origin).replace(/\/$/,'');
    const redirectTo=base+"/update-password";
    const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo});
    if(error)throw error;
    sessionStorage.setItem("hh_password_reset_pending","1");
    passwordRecoveryPending=true;
    $("#modalRoot").innerHTML=`<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="forgotEmailTitle" style="width:min(100%,560px);border:3px solid #1f7a3b;box-shadow:0 18px 60px rgba(20,70,35,.22)"><div style="text-align:center;padding:12px 4px 6px"><div aria-hidden="true" style="font-size:54px;line-height:1.2">📧</div><span class="eyebrow" style="font-weight:900;color:#1f7a3b;font-size:14px">HARVESTHOME ACCOUNT RECOVERY</span><h2 id="forgotEmailTitle" style="font-size:clamp(25px,6vw,32px);margin:10px 0;color:#174d28">CHECK YOUR EMAIL</h2><p style="font-size:16px;line-height:1.6;margin:8px 0">If an account exists for that email address, we’ve sent a secure password-reset link.</p><p style="font-size:15px;line-height:1.55;margin:10px 0;background:#edf8ef;border-radius:10px;padding:12px"><strong>Open your inbox and look for the HarvestHome password-reset email.</strong> If you don’t see it, check your Spam or Junk folder.</p><p style="font-size:13px;line-height:1.5;color:#58665c;margin:8px 0 16px">For your account’s security, this confirmation does not reveal whether the email address is registered.</p><button type="button" class="primary-btn full" data-close>Back to login</button></div></section></div>`;
    $("[data-close]")?.addEventListener("click",close);
  }catch(err){toast(err.message||'Password reset failed.',true)}
}
function showReset(){ queryAll('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal"><button class="modal-close" data-close>×</button><span class="eyebrow">Password reset</span><h2>Create a new password</h2><form id="resetForm"><label>New password<div style="position:relative"><input id="resetPassword" name="password" type="password" minlength="8" required autocomplete="new-password" style="padding-right:46px"><button type="button" class="password-toggle" data-toggle-password="resetPassword" aria-label="Show password" title="Show password" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);z-index:5;border:0;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:4px;touch-action:manipulation">👁️</button></div></label><label>Confirm password<div style="position:relative"><input id="resetConfirmPassword" name="confirm" type="password" minlength="8" required autocomplete="new-password" style="padding-right:46px"><button type="button" class="password-toggle" data-toggle-password="resetConfirmPassword" aria-label="Show password" title="Show password" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);z-index:5;border:0;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:4px;touch-action:manipulation">👁️</button></div></label><button class="primary-btn full">Update password</button></form></div></div>`;$('[data-close]')?.addEventListener('click',close);$('#resetForm')?.addEventListener('submit',resetSubmit);queryAll('[data-toggle-password]').forEach(btn=>btn.addEventListener('click',()=>togglePasswordVisibility(btn)))}
async function resetSubmit(e){
  e.preventDefault();
  const d=Object.fromEntries(new FormData(e.target));
  if(d.password!==d.confirm){toast('Passwords do not match.',true);return}
  try{
    const {error}=await sb.auth.updateUser({password:d.password});
    if(error)throw error;
    sessionStorage.removeItem("hh_password_reset_pending");
    passwordRecoveryPending=false;
    history.replaceState({},document.title,"/");
    state.view="marketplace";
    render();
    toast('Password updated successfully. You can now log in.');
  }catch(err){toast(err.message||'Reset failed.',true)}
}
function privacyModal(){const email=SUPPORT_EMAIL;$('#modalRoot').innerHTML='<div class="modal-backdrop"><div class="modal wide" style="max-height:88vh;overflow:auto"><button class="modal-close" data-close>×</button><span class="eyebrow">HarvestHome</span><h2>Privacy Policy</h2><p><b>Last updated:</b> 2 October 2026</p><p>This Privacy Policy explains how HarvestHome collects, uses, stores and shares information when you use our marketplace.</p><h3>1. Information we collect</h3><p>We may collect account information such as your name and email address; seller profile information; listing details, photos and videos; messages and enquiries; payment and transaction references; and technical information needed to operate and secure the website.</p><h3>2. How we use information</h3><p>We use information to create and manage accounts, publish and display listings, connect buyers and sellers, provide messaging and enquiries, process and verify marketplace payments, provide seller services and rewards, prevent fraud and abuse, moderate listings, maintain security, improve the service and respond to complaints.</p><h3>3. Payments</h3><p>Payments for HarvestHome services may be processed by Paystack or another payment provider identified at checkout. HarvestHome does not need your card PIN, one-time password or full payment credentials. Do not send sensitive payment credentials through marketplace messages.</p><h3>4. Cookies and similar technologies</h3><p>HarvestHome may use browser storage, cookies or similar technologies for login sessions, preferences, security, analytics and service functionality. If Google advertising is enabled, Google and its partners may use cookies, web beacons, IP addresses or similar identifiers to serve and measure advertising, subject to applicable Google policies and your available choices.</p><h3>5. Sharing information</h3><p>Information may be shared with service providers that help operate HarvestHome, such as hosting, authentication, storage, payment, security and analytics providers, where necessary for the requested service or legitimate operation of the platform. Public listing information is visible to marketplace visitors as described when you publish it.</p><h3>6. User choices and account requests</h3><p>You should keep your profile and listing information accurate. For privacy questions, correction requests or other data-related enquiries, contact <a href="mailto:'+email+'?subject=HarvestHome%20Privacy%20Enquiry">'+email+'</a>.</p><h3>7. Security and retention</h3><p>We use reasonable technical and organisational measures to protect information, but no online service can guarantee absolute security. We retain information for as long as reasonably necessary for the service, security, dispute resolution, legal obligations and legitimate business records.</p><h3>8. Children</h3><p>HarvestHome is not intended for children under 18 to create accounts or conduct marketplace transactions. If you believe a child has provided personal information, contact us.</p><h3>9. Updates</h3><p>We may update this Privacy Policy as the service, legal requirements or advertising technology changes. The current version will be published on HarvestHome.</p></div></div>';$('[data-close]')?.addEventListener('click',close)}
function contentPolicyModal(){const email=SUPPORT_EMAIL;$('#modalRoot').innerHTML='<div class="modal-backdrop"><div class="modal wide" style="max-height:88vh;overflow:auto"><button class="modal-close" data-close>×</button><span class="eyebrow">HarvestHome</span><h2>Content & Safety Policy</h2><p><b>Last updated:</b> 21 November 2026</p><p>HarvestHome is a user-generated marketplace. Sellers and buyers are responsible for keeping their contributions lawful, truthful and safe.</p><h3>Allowed content</h3><p>Listings should describe genuine houses, land, equipment, farm produce, services or other marketplace opportunities that the seller is authorised to offer. Photos, videos and descriptions should accurately represent the listing.</p><h3>Prohibited content</h3><p>Do not post scams, impersonation, stolen goods, counterfeit goods, unlawful property offers, dangerous or prohibited goods, fraudulent documents, misleading claims, abusive material, threats, harassment, malware, spam, fake reviews or content that infringes the rights of another person.</p><h3>Moderation</h3><p>Free listings may become publicly visible immediately for 48 hours, but authorised Admins and Moderators can review, block, hide or remove listings that violate HarvestHome rules. Lifetime Listings have no recurring renewal fee, but remain subject to annual policy review and may be kept or removed following that review. Admins and Moderators may also remove unsuitable Lifetime Listings at any time, record the reason and notify the seller. Paid or Featured listings may be subject to the applicable approval workflow. Moderation does not guarantee the accuracy, ownership, legality or value of a listing.</p><h3>Reporting</h3><p>Report suspected fraud, misleading listings, unsafe content or other violations to <a href="mailto:'+email+'?subject=HarvestHome%20Content%20Report">'+email+'</a>. Include the listing link or other useful details where possible.</p><h3>Seller responsibility</h3><p>Because listings can contain user-generated text, images and video, HarvestHome reviews and responds to reports and may restrict accounts or remove content when necessary. Users must not attempt to manipulate rewards, recommendations, views, payments or moderation.</p></div></div>';$('[data-close]')?.addEventListener('click',close)}
function termsModal(){const email=SUPPORT_EMAIL;$('#modalRoot').innerHTML='<div class="modal-backdrop"><div class="modal wide" style="max-height:88vh;overflow:auto"><button class="modal-close" data-close>×</button><span class="eyebrow">HarvestHome</span><h2>Terms & Conditions</h2><p><b>Last updated:</b> 21 November 2026</p><p>These Terms & Conditions govern your use of HarvestHome, an online marketplace for houses and other property, land, equipment and farm produce. By creating an account, publishing a listing, contacting another user or using a HarvestHome service, you agree to these terms.</p><h3>1. What HarvestHome provides</h3><p>HarvestHome provides an online platform that helps users discover listings, publish offers, communicate with other users and purchase optional marketplace services. HarvestHome is generally a marketplace facilitator, not the owner, seller, landlord, agent or manufacturer of the property, land, equipment or produce listed by users.</p><h3>2. Accounts</h3><p>You must provide accurate information and keep your login details secure. You are responsible for activity carried out through your account. One person must not create or operate fake accounts to manipulate listings, recommendations, rewards, reviews or payments. HarvestHome may suspend or close accounts involved in fraud, abuse, impersonation or other serious violations.</p><h3>3. Seller responsibilities</h3><p>Sellers must provide truthful, current and complete listing information, including title, price, location, category, condition, availability and material restrictions. A seller must have the legal authority and any required permission, licence or approval to offer the property, land, equipment or produce. Sellers must not upload fraudulent, stolen, unlawful, dangerous or misleading content.</p><h3>4. Houses, land and property</h3><p>For property and land, buyers should independently verify ownership, title, survey, boundaries, planning status, permitted use, encumbrances, taxes, physical condition and other relevant records with appropriate authorities and qualified professionals before paying or signing an agreement. A HarvestHome listing, seller profile, verification status or moderator approval is not a guarantee of ownership, title, value, legality or suitability.</p><h3>5. Equipment and farm produce</h3><p>Sellers must accurately describe equipment specifications, condition, defects, quantity and availability. Farm-produce sellers should provide truthful information about type, quantity, freshness, processing, expiry or other material characteristics where applicable. Buyers should inspect goods and confirm suitability before completing a transaction.</p><h3>6. Buyer responsibilities</h3><p>Buyers must use truthful account information, communicate respectfully, carry out appropriate due diligence and keep their own receipts, agreements and payment records. Buyers should not send money to another user merely because a listing appears on HarvestHome. Where HarvestHome provides a specific payment flow, use the disclosed payment process and retain the payment reference.</p><h3>7. Payments and HarvestHome services</h3><p>HarvestHome may offer optional paid services such as Featured listing promotions, seller verification and professional seller services. Payment amounts and service descriptions are shown before payment. Payments may be processed by Paystack or another disclosed provider. A payment for a HarvestHome service does not by itself complete a property sale, lease, equipment sale or produce transaction between users. Refunds, cancellations and service-specific conditions are subject to the applicable service terms and applicable law.</p><div class="dashboard-callout"><b>Free, Lifetime and Featured publication</b><p>Sellers may publish a standard listing free of charge immediately for 48 hours. Free listings do not count toward listing-participation, approval, recommendation or unique-buyer referral rewards. Sellers may upgrade an approved listing to a Lifetime Listing for a one-time payment of ₦8,150. A Lifetime Listing has no recurring renewal fee and remains published subject to HarvestHome rules, an annual policy review every 12 months, and the moderation rights described below. Following each annual review, HarvestHome may keep a compliant listing published or remove a listing that no longer meets applicable marketplace requirements. Featured promotion is separate: 7 days for ₦1,150, 14 days for ₦2,150 or 1 month for ₦4,150.</p></div><h3>8. Listing approval and moderation</h3><p>Authorised HarvestHome Admins and Moderators may review, suspend, hide, restore or remove any listing, including a paid Lifetime Listing, where it appears inaccurate, unlawful, unsafe, fraudulent, duplicated, prohibited, unavailable or inconsistent with marketplace standards. Removal reasons are recorded and the seller is notified where practicable. A Lifetime Listing payment does not guarantee uninterrupted publication or exemption from moderation, and removal for policy violations does not automatically qualify for a refund. Approval is a marketplace moderation decision only; it is not a guarantee that the seller or listing is genuine or legally transferable.</p><h3>9. Photos, videos and listing content</h3><p>You must only upload photos, videos, descriptions, logos and other content that you own or are authorised to use. Content must not infringe copyright, trademarks, privacy, publicity or other rights. You grant HarvestHome permission to host, display and reasonably promote your listing content for operating and marketing the marketplace while your listing is available.</p><h3>10. Recommendations, referrals and rewards</h3><p>HarvestHome may reward legitimate seller participation, buyer recommendations and unique buyer referrals from eligible paid/promoted marketplace activity. Free 48-hour listings do not count toward listing-participation rewards, approval rewards, recommendation rewards or unique-buyer referral rewards. Reward thresholds, points, tiers, campaigns and available rewards may change. Rewards are not guaranteed cash payments unless a particular campaign expressly says so. Fake accounts, self-referrals, repeated recommendations, automated activity or other attempts to manipulate the programme may result in reversal of points or loss of eligibility.</p><h3>11. Communication and enquiries</h3><p>Users may contact sellers through HarvestHome features. Do not use messaging, enquiries or contact information for harassment, spam, threats, scams or unlawful activity. HarvestHome may investigate reported abuse and may restrict accounts where necessary to protect users or the platform.</p><h3>12. Prohibited conduct</h3><p>You must not use HarvestHome for fraud, impersonation, scams, money laundering, unlawful property transactions, stolen goods, prohibited goods, harassment, threats, spam, malicious code, fake reviews, price manipulation, payment abuse or any activity that violates applicable law.</p><h3>13. Complaints and suspected fraud</h3><p>Report suspected fraud, misleading listings, payment problems, safety concerns or other complaints promptly to <a href="mailto:'+email+'?subject=HarvestHome%20Complaint%20or%20Enquiry">'+email+'</a>. Please include the listing, seller, payment reference or other relevant details where available. We may request supporting information while investigating a complaint.</p><h3>14. Privacy and personal information</h3><p>HarvestHome uses account, listing, payment and communication information to operate the marketplace and provide requested services. Personal information will be handled in accordance with applicable Nigerian data-protection requirements and any privacy notice or policy published by HarvestHome. Users should avoid posting unnecessary sensitive personal information in public listing descriptions.</p><h3>15. Availability and security</h3><p>We aim to keep HarvestHome available and secure, but websites and online services can experience maintenance, outages, network failures or other interruptions. Keep your own copies of important contracts, receipts, title documents and payment records. Never share your password, one-time authentication codes or payment credentials with another user.</p><h3>16. Transactions between users</h3><p>Unless HarvestHome expressly states otherwise for a particular service, the actual sale, lease or supply agreement is between the relevant buyer and seller. Users are responsible for negotiating and completing their transaction lawfully, including inspection, documentation, taxes, delivery, possession and other obligations that apply to them.</p><h3>17. Limitation of marketplace role</h3><p>HarvestHome does not promise that every listing is accurate, available, genuine, profitable, suitable or legally transferable, and users should carry out their own due diligence. Nothing in these terms excludes a legal right or protection that cannot lawfully be excluded.</p><h3>18. Changes and termination</h3><p>HarvestHome may update these terms as features, business practices or legal requirements change. The current version and update date will be published on the platform. HarvestHome may suspend or terminate access where necessary to enforce these terms, protect users or comply with law. Accrued payment obligations and other provisions that reasonably need to continue will survive account closure.</p><h3>19. Applicable law and disputes</h3><p>These terms are intended to operate consistently with applicable Nigerian law. Where a dispute concerns a transaction between users, the parties should first attempt good-faith resolution and may use applicable regulatory, mediation or judicial remedies. Nothing here prevents a person from exercising a legal right that cannot lawfully be waived.</p><h3>20. Contact</h3><p>HarvestHome complaints and enquiries: <a href="mailto:'+email+'?subject=HarvestHome%20Complaint%20or%20Enquiry">'+email+'</a>.</p><div class="dashboard-callout"><b>Important</b><p>These terms are drafted around the current HarvestHome marketplace features. They are general platform terms, not legal advice. Before a full commercial launch, especially for property/land transactions, privacy, consumer protection, payments, refunds and seller verification, have a Nigerian-qualified lawyer review the final terms and any separate Privacy Policy, Refund Policy and Seller Policy.</p></div></div></div>';$("#modalRoot [data-close]")?.addEventListener('click',close);}
function close(){chatOpenSequence++;chatOpeningConversationId=null;chatOpeningPromise=null;clearInterval(chatTimer);chatTimer=null;activeChatConversationId=null;activeChatPeerId=null;try{localStorage.removeItem(HH_ACTIVE_CHAT_KEY);localStorage.removeItem("hh_listing_modal_open")}catch{}if(activeHarvestCall)endHarvestCall("ended",true).finally(()=>cleanupHarvestCallChannel());else cleanupHarvestCallChannel();$("#modalRoot").innerHTML=""}
function showSignupEmailConfirmation(email){
  const safeEmail=esc(String(email||"").trim());
  $("#modalRoot").innerHTML=`<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="signupEmailTitle" style="width:min(100%,560px);border:3px solid #1f7a3b;box-shadow:0 18px 60px rgba(20,70,35,.22)">
    <div style="text-align:center;padding:10px 2px 4px">
      <div aria-hidden="true" style="font-size:54px;line-height:1.2">📧</div>
      <span class="eyebrow" style="font-weight:800;color:#1f7a3b;font-size:14px">HARVESTHOME SIGN-UP</span>
      <h2 id="signupEmailTitle" style="font-size:clamp(25px,6vw,34px);line-height:1.2;margin:12px 0;color:#17351f">CHECK YOUR EMAIL TO FINISH SIGNING UP</h2>
    </div>
    <div style="background:#edf8ef;border:2px solid #b8dfc0;border-radius:14px;padding:16px;margin:16px 0;text-align:center">
      <p style="font-size:18px;font-weight:750;margin:0 0 8px">One important step left!</p>
      <p style="margin:0">We sent a confirmation link to:</p>
      <p style="font-size:17px;font-weight:800;overflow-wrap:anywhere;margin:8px 0 0">${safeEmail}</p>
    </div>
    <ol style="padding-left:24px;line-height:1.65">
      <li>Open your email inbox and find the message from HarvestHome.</li>
      <li>Tap the <b>confirmation link</b> inside that email.</li>
      <li>After confirming, return to HarvestHome and log in with this email and your password.</li>
    </ol>
    <p style="background:#fff8e6;border-radius:10px;padding:12px;line-height:1.55"><b>Can't see the email?</b> Check your Spam/Junk folder and make sure you entered the correct email address. You may need to wait a few minutes.</p>
    <button type="button" class="primary-btn full" data-signup-login style="font-size:17px;min-height:50px">I understand — go to login</button>
    <p style="font-size:13px;text-align:center;margin:12px 0 0;color:#526455">Your account may not be ready to log in until you confirm your email.</p>
  </section></div>`;
  $("[data-signup-login]")?.addEventListener("click",()=>{close();auth("login")});
  // This confirmation dialog intentionally has no timer. It stays visible until the user closes it or chooses to go to login.
}
let authSubmitInProgress=false;
const signupRequestCooldowns=new Map();
async function authSubmit(e){
  e.preventDefault();
  const form=e.target;
  if(authSubmitInProgress){return}
  const d=Object.fromEntries(new FormData(form));
  const isSignup=state.authMode==="signup";
  if(isSignup&&!["Buyer","Seller"].includes(d.role)){toast("Please choose whether you are signing up as a Buyer or Seller / Agent.",true);return}
  if(isSignup&&!d.age18){toast("You must confirm that you are at least 18 years old to create a HarvestHome account.",true);return}
  if(isSignup&&!d.terms){toast("Please accept the HarvestHome Terms & Conditions and acknowledge the Privacy Policy.",true);return}
  if(!sb){toast("Add your Supabase URL and anon key in Config.js first.",true);return}
  const normalizedEmail=String(d.email||"").trim().toLowerCase();
  const now=Date.now();
  if(isSignup){
    const retryAt=signupRequestCooldowns.get(normalizedEmail)||0;
    if(retryAt>now){
      const seconds=Math.ceil((retryAt-now)/1000);
      toast(`A signup request was just submitted for this email. Please wait ${seconds} seconds before trying again.`,true);
      return;
    }
  }
  authSubmitInProgress=true;
  const submitButton=e.submitter||form.querySelector('button[type="submit"],button:not([type])');
  const originalButtonText=submitButton?.textContent||"";
  if(submitButton){submitButton.disabled=true;submitButton.setAttribute("aria-busy","true");submitButton.textContent=isSignup?"Creating account…":"Logging in…"}
  try{
    if(isSignup){
      const {data,error}=await sb.auth.signUp({email:d.email,password:d.password,options:{data:{full_name:d.name,role:d.role,age_18_confirmed:true,age_18_confirmed_at:new Date().toISOString(),age_policy_version:"2026-11-26"}}});
      if(error)throw error;
      signupRequestCooldowns.set(normalizedEmail,Date.now()+60000);
      if(data.session){close();await loadAuth();state.view="dashboard";render();toast("Account created and signed in.");}
      else{showSignupEmailConfirmation(d.email);}
    }else{
      const {data,error}=await sb.auth.signInWithPassword({email:d.email,password:d.password});
      if(error)throw error;
      authUser=data.user;await loadProfile();close();state.view="marketplace";render();toast("Welcome back.")
    }
  }catch(err){
    toast(err.message||"Authentication failed.",true);
  }finally{
    authSubmitInProgress=false;
    if(submitButton&&submitButton.isConnected){submitButton.disabled=false;submitButton.removeAttribute("aria-busy");submitButton.textContent=originalButtonText;}
  }
}
function resubmitListingDocuments(listingId){
 if(!sb||!authUser){toast("Please sign in again.",true);return}
 const row=json(KEYS.sellerListings,[]).find(x=>String(x.id)===String(listingId)&&String(x.seller_id)===String(authUser.id));
 if(!row){toast("The listing could not be found in your seller workspace.",true);return}
 $("#modalRoot").innerHTML='<div class="modal-backdrop"><div class="modal"><button class="modal-close" data-close>×</button><span class="eyebrow">Supporting documents</span><h2>Update documents</h2><p><b>'+esc(row.title||"Your listing")+'</b></p><p>'+esc(row.compliance_review_note||"Upload the requested or corrected supporting documents. Older submissions remain private for audit; this upload becomes the current review batch.")+'</p><form id="resubmitComplianceForm"><label>Document type<select name="document_type"><option value="ownership">Ownership / authority to sell</option><option value="title_deed">Title deed</option><option value="certificate_of_occupancy">Certificate of Occupancy</option><option value="deed_of_assignment">Deed of Assignment</option><option value="survey_plan">Survey plan</option><option value="vehicle_ownership">Vehicle / machinery proof of ownership</option><option value="dealer_authority">Dealer / consignment authority</option><option value="business_registration">Local business registration document (only where applicable)</option><option value="regulatory_certificate">Regulatory certificate (only where legally required)</option><option value="other">Other official local evidence</option></select></label><label>Registration / certificate number (optional)<input name="registration_reference" maxlength="120" placeholder="Only if applicable"></label><label>New documents (PDF, JPG or PNG; max 10 MB each)<input name="documents" type="file" accept="application/pdf,image/jpeg,image/png" multiple required></label><button class="primary-btn full" type="submit">Submit documents for review</button></form></div></div>';
 bindModal();
 $("#resubmitComplianceForm")?.addEventListener("submit",async e=>{
  e.preventDefault();const form=e.target,files=[...(form.querySelector('[name=documents]')?.files||[])];
  if(!files.length){toast("Choose at least one document.",true);return}
  if(files.some(file=>file.size>10*1024*1024||!["application/pdf","image/jpeg","image/png"].includes(file.type))){toast("Each document must be a PDF, JPG or PNG no larger than 10 MB.",true);return}
  const button=form.querySelector('button[type=submit]');if(button){button.disabled=true;button.textContent="Uploading securely…"}
  const batchId=window.crypto&&window.crypto.randomUUID?window.crypto.randomUUID():"xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==="x"?r:(r&3|8)).toString(16)});
  try{
   for(const file of files){
    const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_");
    const randomName=(window.crypto&&window.crypto.randomUUID?window.crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2))+"-"+safeName;
    const storagePath=authUser.id+"/"+row.id+"/"+randomName;
    const uploaded=await sb.storage.from("seller-documents").upload(storagePath,file,{contentType:file.type,upsert:false});
    if(uploaded.error)throw uploaded.error;
    const meta=await sb.from("seller_listing_documents").insert({listing_id:row.id,seller_id:authUser.id,document_type:form.querySelector('[name=document_type]').value,registration_reference:String(form.querySelector('[name=registration_reference]')?.value||'').trim()||null,submission_batch_id:batchId,storage_path:storagePath,original_file_name:file.name,mime_type:file.type,file_size_bytes:file.size});
    if(meta.error)throw meta.error;
   }
   close();await syncListings();state.view="dashboard";state.dashboardTab="listings";render();toast("Replacement documents submitted. The listing remains private until review.");
  }catch(error){if(button){button.disabled=false;button.textContent="Submit documents for review"}toast(error.message||"Documents could not be submitted.",true)}
 });
}
function listingModal(){if(!user()){auth("login");toast("Log in to create a listing.",true);return}
try{localStorage.setItem("hh_listing_modal_open","1")}catch{}
$("#modalRoot").innerHTML=`<div class="modal-backdrop"><div class="modal wide"><button class="modal-close" data-close>×</button><span class="eyebrow">Seller workspace</span><h2>Create international listing</h2><form id="listingForm" class="form-grid"><div class="span-2 dashboard-callout"><b>Free or Lifetime publication</b><p>Every new listing can be published free immediately for 48 hours. You can later choose a one-time Lifetime Listing upgrade for ₦8,150, with no recurring renewal fees. Lifetime Listings are subject to annual policy review and may be removed by an authorised Admin or Moderator if they no longer meet HarvestHome rules. Featured promotion remains optional: 7 days ₦1,150, 14 days ₦2,150 or 1 month ₦4,150.</p></div><label>Title<input name="title" required></label><label>Country<select name="country" id="listingCountry">${options(C.SUPPORTED_COUNTRIES.map(x=>x.name),state.country)}</select></label><label>Category<select name="category" id="listingCategory">${options(listingCategoryChoices(),"Products")}</select></label><div class="span-2 dashboard-callout" id="complianceGuidance" style="display:none"></div><label class="span-2" id="complianceDocTypeWrap" style="display:none">Document type<select name="compliance_document_type"><option value="ownership">Ownership / authority to sell</option><option value="title_deed">Title deed</option><option value="certificate_of_occupancy">Certificate of Occupancy</option><option value="deed_of_assignment">Deed of Assignment</option><option value="survey_plan">Survey plan</option><option value="vehicle_ownership">Vehicle / machinery proof of ownership</option><option value="dealer_authority">Dealer / consignment authority</option><option value="cac">CAC document (where applicable)</option><option value="scuml">SCUML certificate (only where legally applicable)</option><option value="other">Other supporting document</option></select></label><label class="span-2" id="complianceReferenceWrap" style="display:none">Registration / certificate number (optional)<input name="compliance_registration_reference" maxlength="120" placeholder="Only if applicable"></label><label class="span-2" id="complianceFilesWrap" style="display:none">Supporting documents (PDF, JPG or PNG; max 10 MB each)<input name="compliance_documents" type="file" accept="application/pdf,image/jpeg,image/png" multiple><small class="demo-note">Documents are stored privately for HarvestHome review and are not displayed publicly. Never upload passwords, bank PINs or unrelated personal information.</small></label><label>Location<input name="location" placeholder="City / state / area" required></label><label>Currency<select name="currency" id="listingCurrency">${options(C.SUPPORTED_COUNTRIES.map(x=>x.currency),countryInfo().currency)}</select></label><label>Price<input name="price" type="number" min="0" required></label><label>Type<select name="mode"><option>Sale</option><option>Lease</option></select></label><label>Phone number (optional)<input name="contact_phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="25" placeholder="+234 801 234 5678"><small class="demo-note">Add the number buyers should use to reach you.</small></label><label class="terms-check" style="align-self:center"><input name="show_contact_phone" type="checkbox"> Display my phone number publicly and allow buyers to call me.</label><label class="span-2">Description<textarea name="description" rows="4" required></textarea></label><label class="span-2">Photos (up to ${V5.maxImages})<input name="images" type="file" accept="image/*" multiple></label><label class="span-2">Video (1 file, max ${V5.maxVideoMB} MB)<input name="video" type="file" accept="video/*"></label><div class="span-2" id="mediaUploadStatus" style="display:none"></div><button class="primary-btn span-2" id="publishListingBtn" type="submit">Publish listing</button></form><small class="demo-note">Your free listing is published immediately for 48 hours. You can upgrade an approved listing to a Lifetime Listing for a one-time ₦8,150 payment, with no recurring renewal. Lifetime Listings are reviewed under HarvestHome policy every 12 months and may be removed by an authorised Admin or Moderator if necessary. Featured promotions remain separate. Free listings do not earn HarvestHome reward points. Photos and video upload one at a time with a live 0–100% progress indicator, so you can confirm each file reaches 100% before the next one starts.</small></div></div>`;
const listingCountry=$("#listingCountry"),listingCurrency=$("#listingCurrency");listingCountry?.addEventListener("change",()=>{const info=C.SUPPORTED_COUNTRIES.find(x=>x.name===listingCountry.value);if(info&&listingCurrency)listingCurrency.value=info.currency});const listingCategory=$("#listingCategory"),complianceGuidance=$("#complianceGuidance"),complianceFilesWrap=$("#complianceFilesWrap"),complianceDocTypeWrap=$("#complianceDocTypeWrap"),complianceReferenceWrap=$("#complianceReferenceWrap");
const refreshComplianceGuidance=()=>{
 const category=listingCategory?.value||"",country=listingCountry?.value||state.country||"",required=listingNeedsComplianceDocuments(category);
 if(complianceGuidance){complianceGuidance.style.display=required?"block":"none";complianceGuidance.innerHTML=required?"<b>Document review required before publication</b><p>"+esc(complianceDocumentGuidance(category,country))+"</p><p>Professional Skill Work, ordinary farm produce and ordinary product listings are not automatically subject to this document requirement. HarvestHome may still request evidence when a listing raises a specific safety or fraud concern.</p>":"";}
 if(complianceFilesWrap)complianceFilesWrap.style.display=required?"block":"none";
 if(complianceDocTypeWrap)complianceDocTypeWrap.style.display=required?"block":"none";
 if(complianceReferenceWrap)complianceReferenceWrap.style.display=required?"block":"none";
};
listingCategory?.addEventListener("change",refreshComplianceGuidance);listingCountry?.addEventListener("change",refreshComplianceGuidance);refreshComplianceGuidance();
restoreListingDraft($("#listingForm"));
const imageInput=$("[name=images]"),videoInput=$("[name=video]");
imageInput?.addEventListener("change",()=>checkListingMedia(document.querySelector("#listingForm")));
videoInput?.addEventListener("change",()=>checkListingMedia(document.querySelector("#listingForm")));
bindModal();
const listingForm=$("#listingForm");
listingForm?.addEventListener("input",()=>saveListingDraft(listingForm));
listingForm?.addEventListener("change",()=>saveListingDraft(listingForm));
}
function showListingSubmittedConfirmation(title,listingId){
  let remaining=7,timer=null;
  $("#modalRoot").innerHTML=`<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="listingPublishedTitle">
    <div style="text-align:center;padding:8px 0 2px">
      <div aria-hidden="true" style="font-size:46px;line-height:1.2">🎉✨🧡</div>
      <span class="eyebrow">HarvestHome • Successfully published</span>
      <h2 id="listingPublishedTitle">You're live. Let the buyers find you!</h2>
      <p><strong>${esc(title)}</strong> is now published on the marketplace.</p>
    </div>
    <div class="dashboard-callout">
      <b>🚀 Your listing journey starts now</b>
      <p>Buyers can discover your listing. You can check it in My Listings, or add another product, property or opportunity straight away.</p>
      <small id="listingSuccessCountdown" aria-live="polite">This message will close automatically in 7 seconds.</small>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="primary-btn" id="submittedCreateAnother">＋ Create another listing</button>
      <button class="outline-btn" id="submittedListings">View my listing</button>
      <button class="outline-btn" id="submittedDashboard">My listings</button>
    </div>
  </div></div>`;
  const finish=()=>{if(timer)clearInterval(timer);timer=null;close()};
  $("#submittedCreateAnother")?.addEventListener("click",()=>{finish();listingModal()});
  $("#submittedListings")?.addEventListener("click",()=>{if(timer)clearInterval(timer);timer=null;openListingDetails(listingId)});
  $("#submittedDashboard")?.addEventListener("click",finish);
  timer=setInterval(()=>{
    remaining--;
    const note=$("#listingSuccessCountdown");
    if(note)note.textContent=remaining>0?`This message will close automatically in ${remaining} second${remaining===1?"":"s"}.`:"Closing…";
    if(remaining<=0)finish();
  },1000);
}

async function uploadListingMediaWithProgress(bucket,path,file,onProgress){
 if(C.IMAGEKIT_UPLOADS_ENABLED){
  const {data,error}=await sb.auth.getSession();
  if(error)throw error;
  const accessToken=data.session?.access_token;
  if(!accessToken)throw new Error("Your session expired. Please sign in again.");
  const authResponse=await fetch("/api/imagekit/auth",{method:"GET",headers:{Authorization:"Bearer "+accessToken,Accept:"application/json"},cache:"no-store"});
  let authPayload={};try{authPayload=await authResponse.json()}catch{}
  if(!authResponse.ok)throw new Error(authPayload.error||"ImageKit upload authentication is not configured yet.");
  const listingId=String(path||"").split("/")[1]||"unassigned";
  const body=new FormData();
  body.append("file",file,file.name||"harvesthome-upload");
  body.append("fileName",file.name||"harvesthome-upload");
  body.append("publicKey",authPayload.publicKey);
  body.append("token",authPayload.token);
  body.append("signature",authPayload.signature);
  body.append("expire",String(authPayload.expire));
  body.append("folder","/harvesthome/listings/"+authUser.id+"/"+listingId);
  body.append("useUniqueFileName","true");
  body.append("overwriteFile","false");
  const result=await new Promise((resolve,reject)=>{
   const xhr=new XMLHttpRequest();
   xhr.open("POST","https://upload.imagekit.io/api/v1/files/upload",true);
   xhr.upload.onprogress=e=>{if(e.lengthComputable&&typeof onProgress==="function")onProgress(Math.round(e.loaded/e.total*100))};
   xhr.onload=()=>{let payload={};try{payload=JSON.parse(xhr.responseText)}catch{}if(xhr.status>=200&&xhr.status<300&&payload.url&&payload.filePath)resolve(payload);else reject(new Error(payload.message||payload.help||"ImageKit could not upload this media file."))};
   xhr.onerror=()=>reject(new Error("Network error while uploading to ImageKit."));
   xhr.onabort=()=>reject(new Error("Media upload was cancelled."));
   xhr.send(body);
  });
  return {url:result.url,storagePath:"imagekit:"+result.filePath};
 }
 return new Promise(async(resolve,reject)=>{try{const {data,error}=await sb.auth.getSession();if(error)throw error;const token=data.session?.access_token;if(!token)throw new Error("Your session expired. Please sign in again.");const url=C.SUPABASE_URL.replace(/\/$/,"")+"/storage/v1/object/"+bucket+"/"+path.split("/").map(encodeURIComponent).join("/");const xhr=new XMLHttpRequest();xhr.open("POST",url,true);xhr.setRequestHeader("Authorization","Bearer "+token);xhr.setRequestHeader("apikey",C.SUPABASE_ANON_KEY);xhr.setRequestHeader("x-upsert","false");const body=new FormData();body.append("cacheControl","31536000");body.append("",file,file.name||"upload");xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(Math.round(e.loaded/e.total*100))};xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300)resolve({url:null,storagePath:path});else{let msg="Media upload failed.";try{const response=JSON.parse(xhr.responseText);msg=response.message||response.error||msg}catch{}reject(new Error(msg))}};xhr.onerror=()=>reject(new Error("Network error while uploading media."));xhr.onabort=()=>reject(new Error("Media upload was cancelled."));xhr.send(body)}catch(err){reject(err)}})
}
async function checkListingMedia(form){
 const root=$("#mediaUploadStatus"),btn=$("#publishListingBtn");
 const imageInput=form?.querySelector('[name=images]'),videoInput=form?.querySelector('[name=video]');
 const images=[...(imageInput?.files||[])],video=videoInput?.files?.[0]||null;
 const files=[...images,...(video?[video]:[])];
 if(!root)return true;
 if(!files.length){root.style.display="none";if(btn)btn.disabled=false;return true}
 let allOk=true;
 root.style.display="block";
 root.innerHTML='<div class="dashboard-callout"><b>Checking your media…</b><p>We are checking each photo and video before you publish.</p><div style="margin-top:8px">'+files.map((file,i)=>'<div style="margin:7px 0;padding:8px 10px;background:#fff;border:1px solid #e5e7eb;border-radius:10px"><div style="display:flex;justify-content:space-between;gap:8px"><span>'+(file.type.startsWith("video/")?"🎥":"📷")+' '+esc(file.name)+'</span><b data-preview-pct="'+i+'">Checking…</b></div><div style="height:7px;background:#edf0ea;border-radius:99px;overflow:hidden;margin-top:7px"><div data-preview-bar="'+i+'" style="height:100%;width:0%;background:#1d6f42"></div></div></div>').join("")+'</div></div>';
 if(images.length>C.MAX_IMAGE_FILES){
  allOk=false;
  const p=root.querySelector("p");if(p)p.textContent="You selected too many photos. Maximum allowed: "+C.MAX_IMAGE_FILES+".";
 }
 for(let i=0;i<files.length;i++){
  const file=files[i],label=document.querySelector('[data-preview-pct="'+i+'"]'),bar=document.querySelector('[data-preview-bar="'+i+'"]');
  let ok=true,msg="Ready ✓";
  if(file.type.startsWith("image/")){
   try{
    await new Promise((resolve,reject)=>{
      const u=URL.createObjectURL(file),im=new Image();
      im.onload=()=>{URL.revokeObjectURL(u);resolve()};
      im.onerror=()=>{URL.revokeObjectURL(u);reject(new Error("The image cannot be read."))};
      im.src=u;
    });
   }catch(e){ok=false;msg="Not compatible ✕"}
  }else if(file.type.startsWith("video/")){
   if(file.size>C.MAX_VIDEO_MB*1024*1024){ok=false;msg="Too large ✕"}
  }else{ok=false;msg="Unsupported file ✕"}
  if(!ok)allOk=false;
  if(label){label.textContent=msg;label.style.color=ok?"#15803d":"#b91c1c"}
  if(bar){bar.style.width="100%";bar.style.background=ok?"#16a34a":"#dc2626"}
 }
 if(btn)btn.disabled=!allOk;
 const p=root.querySelector("p");
 if(p)p.textContent=allOk?"All selected media are compatible and ready to upload.":"Remove or replace any file marked ✕ before publishing.";
 return allOk;
}
function listingNeedsComplianceDocuments(category){
 return ["Houses","Land","Commercial Property","Vehicles & Machinery"].includes(String(category||"").trim());
}
function complianceDocumentGuidance(category,country){
 const evidenceByCountry={
  "Nigeria":"Examples: relevant land/property title or authority documents; vehicle registration/ownership papers; and CAC business-registration evidence only where the seller is acting as a registered company. SCUML is not a general seller requirement.",
  "Ghana":"Examples: relevant Lands Commission/title or authority documents; DVLA vehicle registration/ownership papers; and Office of the Registrar of Companies business-registration evidence where applicable.",
  "Kenya":"Examples: relevant land title or authority documents; NTSA vehicle registration/logbook evidence; and Business Registration Service records where applicable.",
  "South Africa":"Examples: relevant Deeds Registry/title or authority documents; NaTIS vehicle registration papers; and CIPC business-registration evidence where applicable.",
  "United Kingdom":"Examples: relevant HM Land Registry/title or authority documents; vehicle registration documents (noting that a V5C is not, by itself, proof of ownership); and Companies House records where applicable.",
  "United States":"Examples: relevant county/state property deed or authority documents; state-issued vehicle title; and state business-registration records where applicable.",
  "Canada":"Examples: relevant provincial land-title or authority documents; provincial vehicle ownership/permit documents; and provincial or federal business-registration records where applicable.",
  "United Arab Emirates":"Examples: relevant land-department/property title or authority documents; vehicle registration card; and the applicable emirate's trade licence where the seller is a registered business."
 };
 const categoryText={
  "Houses":"Provide evidence that you own the property or are authorised to market it.",
  "Land":"Provide relevant land title/ownership evidence and authority to market the land. A document upload alone does not guarantee title validity.",
  "Commercial Property":"Provide ownership or authority-to-market evidence. Business registration evidence may be requested only where relevant.",
  "Vehicles & Machinery":"Provide vehicle/machinery ownership evidence or dealer/consignment authority where appropriate.",
  "Equipment":"For high-value equipment, provide ownership or dealer/consignment authority evidence. Ordinary low-risk items may receive risk-based checks."
 };
 const countryName=String(country||"");
 return (categoryText[String(category||"")]||"")+
  " Examples of locally relevant evidence for "+(countryName||"your country")+": "+
  (evidenceByCountry[countryName]||"the equivalent official ownership, title, registration or written-authority document recognised in your jurisdiction.")+
  " These are examples, not a legal determination. If your document has a different local name, choose Other official local evidence and explain it to the reviewer. HarvestHome does not certify legal title.";
}
async function listingSubmit(e){
e.preventDefault();
const form=e.target,fd=new FormData(form),d=Object.fromEntries(fd),
images=[...form.querySelector('[name=images]').files],video=form.querySelector('[name=video]').files[0],complianceFiles=[...(form.querySelector('[name=compliance_documents]')?.files||[])],
submitBtn=$("#publishListingBtn"),statusRoot=$("#mediaUploadStatus");
if(!(await checkListingMedia(form))){toast("Please replace the media marked ✕ before publishing.",true);return}
if(images.length>C.MAX_IMAGE_FILES){toast("Please select no more than "+C.MAX_IMAGE_FILES+" photos.",true);return}
if(video&&video.size>C.MAX_VIDEO_MB*1024*1024){toast("Video must be "+C.MAX_VIDEO_MB+" MB or smaller.",true);return}
const categorySelect=form.querySelector('[name="category"]');
d.category=normalizeCategory(categorySelect?.value||d.category);
if(!listingCategoryChoices().includes(d.category)){toast("Please select a valid listing category.",true);return}
const requiresCompliance=listingNeedsComplianceDocuments(d.category);
if(requiresCompliance&&!complianceFiles.length&&!form.dataset.listingId){toast("This category needs supporting ownership or authority documents before it can be published.",true);return}
if(complianceFiles.some(file=>file.size>10*1024*1024||!["application/pdf","image/jpeg","image/png"].includes(file.type))){toast("Each supporting document must be a PDF, JPG or PNG no larger than 10 MB.",true);return}
try{
 if(!sb||!authUser)throw new Error("Seller listing service is unavailable. Please sign in again.");
 const existingId=form.dataset.listingId||"";
 if(!existingId){
  const {data:similar,error:similarError}=await sb.from("listings")
    .select("id,title,location,category,price,currency,mode,status,created_at")
    .eq("seller_id",authUser.id)
    .neq("status","deleted")
    .order("created_at",{ascending:false})
    .limit(50);
  if(similarError)throw similarError;
  const norm=v=>String(v||"").trim().toLowerCase().replace(/\\s+/g," ");
  const same=(similar||[]).find(x=>
    norm(x.title)===norm(d.title)&&
    norm(x.location)===norm(d.location)&&
    norm(x.category)===norm(d.category)&&
    norm(x.mode)===norm(d.mode)&&
    Number(x.price)===Number(d.price)&&
    norm(x.currency)===norm(d.currency)
  );
  if(same){
    const ok=window.confirm(
      "We found a similar listing you already posted: \\n\\n"+
      (same.title||"Untitled listing")+" — "+(same.location||"")+"\\n"+
      "Status: "+(same.status||"unknown")+"\\n\\n"+
      "This is only a warning. If you did not find a buyer and want to advertise the same property or product again, you can continue.\\n\\nContinue publishing this listing?"
    );
    if(!ok)return;
  }
}
 if(!sb||!authUser)throw new Error("Seller listing service is unavailable. Please sign in again.");
 let row=null,resumeId=form.dataset.listingId||"";
 if(existingId){
  const existing=await sb.from("listings").select("*").eq("id",existingId).eq("seller_id",authUser.id).maybeSingle();
  if(existing.error)throw existing.error;
  if(!existing.data)throw new Error("The saved listing could not be found. Please start a new listing.");
  row=existing.data;
  if(row.status!=="pending")throw new Error("This listing is no longer pending and cannot be retried.");
 }else{
  const contactPhone=String(d.contact_phone||"").trim().replace(/[^0-9+]/g,"");
  if(d.show_contact_phone&&(!/^\+?[0-9]{7,15}$/.test(contactPhone)))throw new Error("Enter a valid phone number with country code, or leave public calling turned off.");
  const payload={seller_id:authUser.id,country:d.country,location:d.location,category:d.category,title:d.title,description:d.description,price:Number(d.price),currency:d.currency,mode:d.mode,contact_phone:d.show_contact_phone?contactPhone:null,status:"pending",publication_plan:"free",publish_expires_at:null};
  const inserted=await sb.from("listings").insert(payload).select().single();
  if(inserted.error)throw inserted.error;
  row=inserted.data;
  form.dataset.listingId=row.id;
  const cached=json(KEYS.sellerListings,[]).filter(x=>String(x.id)!==String(row.id));
  put(KEYS.sellerListings,[{...row,seller:authUser.user_metadata?.full_name||authUser.email||"HarvestHome Seller",images:[],video:null},...cached]);
  // Free publication is intentionally excluded from the reward programme.
 }
 if(requiresCompliance&&complianceFiles.length){
  if(statusRoot){statusRoot.style.display="block";statusRoot.innerHTML='<div class="dashboard-callout"><b>Uploading private supporting documents…</b><p>Documents are not public. HarvestHome staff will review them before this listing can appear.</p></div>';}
  const documentType=String(d.compliance_document_type||"other");
  const submissionBatchId=window.crypto&&window.crypto.randomUUID?window.crypto.randomUUID():"xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==="x"?r:(r&3|8)).toString(16)});
  for(const file of complianceFiles){
   const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_");
   const randomName=(window.crypto&&crypto.randomUUID?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2))+"-"+safeName;
   const storagePath=authUser.id+"/"+row.id+"/"+randomName;
   const uploaded=await sb.storage.from("seller-documents").upload(storagePath,file,{contentType:file.type,upsert:false});
   if(uploaded.error)throw uploaded.error;
   const meta=await sb.from("seller_listing_documents").insert({listing_id:row.id,seller_id:authUser.id,document_type:documentType,registration_reference:String(d.compliance_registration_reference||"").trim()||null,submission_batch_id:submissionBatchId,storage_path:storagePath,original_file_name:file.name,mime_type:file.type,file_size_bytes:file.size});
   if(meta.error)throw meta.error;
  }
 }
 if(statusRoot){
  statusRoot.style.display="block";
  statusRoot.innerHTML='<div class="dashboard-callout"><b>Listing created. Uploading your media…</b><p id="mediaProgressText">Preparing the first file…</p></div>';
 }
 if(submitBtn){submitBtn.disabled=true;submitBtn.textContent=resumeId?"Resuming uploads…":"Uploading media…"}
 let cover_url=row.cover_url||null,video_url=row.video_url||null;
 const existingMedia=await sb.from("listing_media").select("media_type,storage_path").eq("listing_id",row.id);
 if(existingMedia.error)throw existingMedia.error;
 const uploadedPaths=new Set((existingMedia.data||[]).map(m=>String(m.storage_path||"")));
 const files=[...images.map((file,i)=>({file,type:"image",index:i,label:"Photo "+(i+1)})),...(video?[{file:video,type:"video",index:images.length,label:"Video"}]:[])];
 for(let i=0;i<files.length;i++){
  const item=files[i];let uploadFile=item.file;if(item.type==="image")uploadFile=await optimizeListingImage(item.file);const safeName=uploadFile.name.replace(/[^a-zA-Z0-9._-]/g,"_"),alreadyUploaded=[...uploadedPaths].some(p=>p.endsWith("-"+safeName));
  const pctText=$("#mediaProgressText"),previewIndex=item.type==="image"?item.index:images.length;
  if(alreadyUploaded){
   const label=document.querySelector('[data-preview-pct="'+previewIndex+'"]'),bar=document.querySelector('[data-preview-bar="'+previewIndex+'"]');
   if(label)label.textContent="Already uploaded ✓";
   if(bar){bar.style.width="100%";bar.style.background="#16a34a"}
   if(pctText)pctText.textContent=item.label+" already uploaded ✓";
   continue;
  }
  const mediaPath=authUser.id+"/"+row.id+"/"+(item.type==="image"?"images":"video")+"/"+Date.now()+"-"+safeName;
  if(pctText)pctText.textContent=item.label+" of "+files.length+" — 0% ("+item.file.name+")";
  try{
   const uploadResult=await uploadListingMediaWithProgress("listing-media",mediaPath,uploadFile,p=>{
    if(pctText)pctText.textContent=item.label+" of "+files.length+" — "+p+"% ("+item.file.name+")";
    const bar=document.querySelector('[data-preview-bar="'+previewIndex+'"]'),label=document.querySelector('[data-preview-pct="'+previewIndex+'"]');
    if(bar)bar.style.width=p+"%";
    if(label)label.textContent=p+"%";
   });
   const pub=uploadResult?.url||sb.storage.from("listing-media").getPublicUrl(mediaPath).data.publicUrl;
   const storedMediaPath=uploadResult?.storagePath||mediaPath;
   if(item.type==="image"){
    if(!cover_url)cover_url=pub;
    const mr=await sb.from("listing_media").insert({listing_id:row.id,media_type:"image",storage_path:storedMediaPath});
    if(mr.error)throw mr.error;
   }else{
    video_url=pub;
    const mr=await sb.from("listing_media").insert({listing_id:row.id,media_type:"video",storage_path:storedMediaPath});
    if(mr.error)throw mr.error;
   }
   uploadedPaths.add(storedMediaPath);
   const bar=document.querySelector('[data-preview-bar="'+previewIndex+'"]'),label=document.querySelector('[data-preview-pct="'+previewIndex+'"]');
   if(bar){bar.style.width="100%";bar.style.background="#16a34a"}
   if(label)label.textContent="100% ✓";
   if(pctText)pctText.textContent=item.label+" — 100% complete. Starting the next file…";
  }catch(mediaErr){
   if(submitBtn){submitBtn.disabled=false;submitBtn.textContent="Retry / finish listing"}
   if(pctText)pctText.textContent=item.label+" upload failed: "+(mediaErr.message||"Please try again.");
   toast("Media upload stopped at "+item.label+". Your listing is saved; press Retry / finish listing to continue.",true);
   console.warn("Listing media upload failed:",mediaErr.message);
   return;
  }
 }
 {
  // A free listing becomes publicly visible only after its submission and media uploads finish.
  // Start its 48-hour public period at successful publication, even when no media was attached.
  const publishExpiresAt=new Date(Date.now()+48*60*60*1000).toISOString();
  const publishUpdate=requiresCompliance
    ?{cover_url:cover_url||row.cover_url,video_url:video_url||row.video_url}
    :{status:"approved",publication_plan:"free",publish_expires_at:publishExpiresAt};
  if(!cover_url)delete publishUpdate.cover_url;
  if(!video_url)delete publishUpdate.video_url;
  const ur=await sb.from("listings").update(publishUpdate).eq("id",row.id).eq("seller_id",authUser.id);
  if(ur.error)throw ur.error;
 }
 await syncListings();
 if(statusRoot)statusRoot.innerHTML=requiresCompliance
  ?'<div class="dashboard-callout"><b>Documents submitted for review ✓</b><p>Your listing is saved but will remain private until HarvestHome reviews and approves the supporting documents. A successful payment does not replace document review.</p></div>'
  :'<div class="dashboard-callout"><b>All uploads complete — 100% ✓</b><p>Every selected photo and video has finished uploading. Your free listing is now public for 48 hours. Paid Featured promotions require moderator approval.</p></div>';
 try{localStorage.removeItem(HH_LISTING_DRAFT_KEY)}catch{}
 const completedListingForm=$("#listingForm");if(completedListingForm){completedListingForm.reset();completedListingForm.removeAttribute("data-listing-id")}
 if(!resumeId&&!requiresCompliance){
  const saved=await createNotification(authUser.id,"listing_published","Listing published",'Your free listing "'+d.title+'" is now public for 48 hours. A moderator may block or remove it if necessary.',row.id);
  if(saved)await syncNotifications();
 }
 close();
 state.view="dashboard";state.dashboardTab="listings";render();
 if(!requiresCompliance)showListingSubmittedConfirmation(d.title||row.title,row.id);
 toast(requiresCompliance?"Listing saved and awaiting document review.":(files.length?"All listing media uploaded successfully.":"Listing submitted successfully."));
 return;
}catch(err){
 if(submitBtn){submitBtn.disabled=false;submitBtn.textContent="Publish listing"}
 toast(err.message||"The listing could not be saved.",true);
}
}
async function linkSuccessfulPayment(paymentId){
  const select=document.querySelector('[data-link-select="'+paymentId+'"]');
  const listingId=select?.value||'';
  if(!listingId){toast('Select the exact listing this successful payment is for.',true);return}
  try{
    const {data,error}=await sb.rpc('link_successful_payment_to_listing',{p_payment_id:paymentId,p_listing_id:listingId});
    if(error)throw error;
    if(!data?.linked)throw new Error(data?.reason||'Payment could not be linked.');
    toast('Successful payment linked to the selected listing. You can now approve it.');
    await syncPayments();
    render();
  }catch(e){toast(e.message||'Payment could not be linked.',true)}
}
async function moderate(cmd){
 const [action,id]=cmd.split(':');
 let moderationReason='';
 if(action==='delete'){moderationReason=prompt('Why are you removing this listing? This reason will be saved in the moderation history and sent to the seller:')||'';if(moderationReason.trim().length<5){toast('Please provide a clear removal reason (at least 5 characters).',true);return;}moderationReason=moderationReason.trim();}
 if(action==='keep'&&!confirm('The annual review is due. Keep this Lifetime Listing published for another year?'))return;
 if(action==='keep')moderationReason='Annual policy review: listing remains suitable for HarvestHome.';
 if(action==='restore'){moderationReason=prompt('Why are you restoring this listing?')||'';if(moderationReason.trim().length<5){toast('Please provide a restoration reason (at least 5 characters).',true);return;}moderationReason=moderationReason.trim();}
 const clicked=document.querySelector('[data-mod="'+cmd+'"]');
 if(clicked){clicked.disabled=true;clicked.textContent=action==='approve'?'Checking…':action==='reject'?'Rejecting…':action==='keep'?'Reviewing…':action==='restore'?'Restoring…':'Removing…';clicked.style.opacity='0.65';}
 if(action==='approve')toast('Checking payment for this listing…');
 if(sb&&authUser){
  try{
   const {data:listing,error:fetchError}=await sb.from('listings').select('id,title,seller_id,status,publication_plan,lifetime_review_due_at').eq('id',id).maybeSingle();
   if(fetchError)throw fetchError;
   if(!listing)throw new Error('Listing not found.');

   if(action==='approve'){
    const {data:result,error:approvalError}=await sb.rpc('approve_paid_listing',{p_listing_id:id});
    if(approvalError)throw approvalError;
    if(!result?.approved){
      if(result?.compliance_required){
        toast('Approval blocked: required seller documents must be reviewed and approved first.',true);
        await createNotification(listing.seller_id,'document_review','Documents required before publication','Your listing "'+listing.title+'" is waiting for supporting document review. A successful payment does not replace this check.',listing.id);
      }else{
        toast('Approval blocked: no successful payment is linked to this exact listing.',true);
        await createNotification(authUser.id,'payment_required','Payment required before approval',`Listing "${listing.title}" cannot be approved because no successful payment is linked to this exact listing.`,listing.id);
      }
      render();
      return;
    }
   }else if(action==='delete'||action==='keep'||action==='restore'){
    const p_action=action==='delete'?'remove':action;
    const {data:result,error}=await sb.rpc('review_lifetime_listing',{p_listing_id:id,p_action,p_reason:moderationReason});
    if(error)throw error;if(!result?.success)throw new Error(result?.message||'The moderation action could not be completed.');
   }else{
    const status='rejected';
    const {data:updatedListing,error}=await sb.from('listings').update({status}).eq('id',id).select('id,status').maybeSingle();
    if(error)throw error;
    if(!updatedListing||updatedListing.status!==status)throw new Error('The listing status could not be updated in Supabase. Please check the moderator permissions for listings.');
    await createNotification(listing.seller_id,'listing_review','Listing not approved',`Your listing "${listing.title}" was not approved. Please review the listing details and submit an updated listing if needed.`,listing.id);
   }

   const status=action==='approve'||action==='keep'||action==='restore'?'approved':action==='reject'?'rejected':'deleted';
   const cachedListings=json(KEYS.sellerListings,[]);
   const cachedListing=cachedListings.find(x=>String(x.id)===String(id));
   if(cachedListing){cachedListing.status=status;cachedListing.updated_at=new Date().toISOString();put(KEYS.sellerListings,cachedListings);}
   if(action==='approve'){
    toast('Listing approved immediately.');
    try{await sb.rpc('award_listing_approval_reward',{p_listing_id:id})}catch(e){console.warn('Approval reward could not be recorded:',e.message)}
    await createNotification(listing.seller_id,'listing_review','Listing approved',`Your listing "${listing.title}" has been approved and is now visible on HarvestHome.`,listing.id);
   }
   await syncListings();await syncAdminRewards();
   toast(action==='delete'?'Listing removed and seller notified.':action==='keep'?'Annual review complete. The Lifetime Listing remains published for another year.':action==='restore'?'Listing restored and seller notified.':`Listing ${action==='approve'?'approved':'rejected'} and seller notified.`);
   render();
   return;
  }catch(e){toast(e.message||'Moderation action failed.',true);return}
 }
 let ls=json(KEYS.sellerListings,[]);
 if(action==='delete'){
  ls=ls.filter(x=>x.id!==id);
  toast('Listing removed.');
 }else{
  let l=ls.find(x=>x.id===id);
  if(!l)return;
  l.status=action==='approve'?'approved':'rejected';
  toast(`Listing ${l.status}.`);
 }
 put(KEYS.sellerListings,ls);
 render()
}
async function renewFreeListing(id){
  if(!sb||!authUser){toast("Please sign in to renew your listing.",true);return}
  try{
    const {data:row,error:fetchError}=await sb.from("listings")
      .select("id,title,seller_id,status,publication_plan,publish_expires_at")
      .eq("id",id).eq("seller_id",authUser.id).maybeSingle();
    if(fetchError)throw fetchError;
    if(!row)throw new Error("We couldn't find this listing under your account.");
    if(String(row.status||"").toLowerCase()!=="approved"||!isFreeListing(row))
      throw new Error("Only your approved free listings can be extended this way.");
    const now=Date.now();
    const currentExpiry=row.publish_expires_at?new Date(row.publish_expires_at).getTime():0;
    const extensionBase=Math.max(now,Number.isFinite(currentExpiry)?currentExpiry:0);
    const expiresAt=new Date(extensionBase+48*60*60*1000).toISOString();
    const confirmText=currentExpiry>now
      ?"Add another 48 hours to the current publication period? Your listing, photos and messages will stay unchanged."
      :"Renew this expired listing for another 48 hours? It will reuse the same listing, photos and messages—no duplicate will be created.";
    if(!window.confirm(confirmText))return;
    const {data:updated,error:updateError}=await sb.from("listings")
      .update({publish_expires_at:expiresAt,updated_at:new Date().toISOString()})
      .eq("id",id).eq("seller_id",authUser.id).eq("status","approved").eq("publication_plan","free")
      .select("id,publish_expires_at").maybeSingle();
    if(updateError)throw updateError;
    if(!updated)throw new Error("The listing wasn't renewed. Please refresh and try again.");
    await syncListings();
    state.view="dashboard";state.dashboardTab="listings";render();
    toast(currentExpiry>now?"Publication extended by 48 hours.":"Listing renewed! It is public for another 48 hours.");
  }catch(err){toast(err.message||"The listing could not be renewed.",true)}
}
async function markListingSold(id){
  if(!sb||!authUser){toast("Please sign in again to update this listing.",true);return}
  const listing=json(KEYS.sellerListings,[]).find(x=>String(x.id)===String(id));
  if(!listing||String(listing.seller_id)!==String(authUser.id)){toast("This listing does not belong to your account.",true);return}
  if(listing.is_sold){toast("This listing is already marked as sold.");return}
  if(!window.confirm("Confirm that this product or property has been sold? The listing will remain visible with a SOLD label."))return;
  try{
    const {data:updated,error}=await sb.from("listings").update({is_sold:true,updated_at:new Date().toISOString()}).eq("id",id).eq("seller_id",authUser.id).eq("status","approved").select("id,is_sold").maybeSingle();
    if(error)throw error;
    if(!updated||!updated.is_sold)throw new Error("The listing could not be marked as sold. Please refresh and try again.");
    await syncListings();
    state.view="dashboard";state.dashboardTab="listings";render();
    toast("Listing marked as sold.");
  }catch(error){toast(error.message||"Could not mark this listing as sold.",true)}
}
async function editListingPrice(id){
  if(!sb||!authUser){toast("Please sign in again to edit this price.",true);return}
  const listing=json(KEYS.sellerListings,[]).find(x=>String(x.id)===String(id));
  if(!listing||String(listing.seller_id)!==String(authUser.id)){toast("This listing does not belong to your account.",true);return}
  const entered=window.prompt("Enter the new listing price ("+(listing.currency||"NGN")+").",String(listing.price??""));
  if(entered===null)return;
  const priceText=entered.trim().replace(/,/g,"");
  const price=Number(priceText);
  if(!priceText||!Number.isFinite(price)||price<0){toast("Please enter a valid price of zero or more.",true);return}
  if(price===Number(listing.price)){toast("The price has not changed.");return}
  try{
    const {data:updated,error}=await sb.from("listings").update({price,updated_at:new Date().toISOString()}).eq("id",id).eq("seller_id",authUser.id).neq("status","deleted").select("id,price").maybeSingle();
    if(error)throw error;
    if(!updated)throw new Error("The price could not be updated. Please refresh and try again.");
    await syncListings();
    state.view="dashboard";state.dashboardTab="listings";render();
    toast("Listing price updated successfully.");
  }catch(error){toast(error.message||"Could not update the listing price.",true)}
}
async function del(id){
  if(!window.confirm("Delete this listing from your public marketplace? It will be hidden from buyers, while linked payment and chat history are preserved."))return;
  if(sb&&authUser){
    try{
      // Soft-delete the seller's own listing instead of hard-deleting it.
      // This avoids foreign-key conflicts with payments, messages, and media.
      const {data:updated,error}=await sb.from("listings")
        .update({status:"deleted"})
        .eq("id",id)
        .eq("seller_id",authUser.id)
        .select("id,status")
        .maybeSingle();
      if(error)throw error;
      if(!updated)throw new Error("We couldn't delete this listing. Please make sure it belongs to your account and try again.");
      const cached=json(KEYS.sellerListings,[]);
      put(KEYS.sellerListings,cached.filter(x=>String(x.id)!==String(id)));
      await syncListings();
      state.view="dashboard";
      state.dashboardTab="listings";
      render();
      toast("Listing deleted from the marketplace.");
      return;
    }catch(err){toast(err.message||"Listing could not be deleted.",true);return}
  }
  put(KEYS.sellerListings,json(KEYS.sellerListings,[]).filter(x=>String(x.id)!==String(id)));
  render();
  toast("Listing deleted.")
}
const HH_HOME_HERO_SLIDES=[
 {key:"marketplace",eyebrow:"🌍 Global marketplace",title:"Buy, sell & lease",accent:"what matters.",description:"Discover houses, land, products and farm produce across markets around the world.",icon:"🌎",cardTitle:"One marketplace. Many markets.",cardDescription:"Start in Nigeria and discover opportunities across international markets.",link:"/\u0023categories",linkText:"Browse categories →"},
 {key:"news",eyebrow:"📰 News & Insights",title:"Stories that",accent:"inform & connect.",description:"Explore useful reporting, current affairs and insights from Nigeria, Africa and around the world.",icon:"📰",cardTitle:"Stay informed. See the bigger picture.",cardDescription:"Read the latest stories, explainers and updates from the HarvestHome newsroom.",link:"/news-insights",linkText:"Explore News & Insights →"},
 {key:"ads",eyebrow:"📣 Market Ads",title:"Put your business",accent:"in the spotlight.",description:"Reach more people by promoting your products, services and business to the HarvestHome community.",icon:"📢",cardTitle:"Make your offer more visible.",cardDescription:"Discover advertising opportunities and ways to showcase your business on HarvestHome.",link:"/advertise",linkText:"Explore Market Ads →"}
];
let hhHomeHeroIndex=0;
function updateHarvestHomeHero(){
 const hero=document.querySelector("[data-hh-hero]");
 if(!hero)return;
 const slide=HH_HOME_HERO_SLIDES[hhHomeHeroIndex%HH_HOME_HERO_SLIDES.length];
 hero.dataset.theme=slide.key;
 const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value};
 set("hhHeroEyebrow",slide.eyebrow);
 set("hhHeroTitle",slide.title);
 set("hhHeroAccent",slide.accent);
 set("hhHeroDescription",slide.description);
 set("hhHeroCardIcon",slide.icon);
 set("hhHeroCardTitle",slide.cardTitle);
 set("hhHeroCardDescription",slide.cardDescription);
 const link=document.getElementById("hhHeroCardLink");
 if(link){link.href=slide.link;link.textContent=slide.linkText}
 hero.classList.remove("hh-hero-enter");
 void hero.offsetWidth;
 hero.classList.add("hh-hero-enter");
 hhHomeHeroIndex=(hhHomeHeroIndex+1)%HH_HOME_HERO_SLIDES.length;
}
setTimeout(updateHarvestHomeHero,700);
setInterval(updateHarvestHomeHero,7000);
setInterval(()=>{queryAll("[data-listing-countdown]").forEach(el=>{const l=listings().find(x=>String(x.id)===String(el.dataset.listingCountdown));if(l)el.textContent="⏳ "+formatFreeCountdown(l);})},1000);
if(sb){const publicSharedLink=(()=>{const p=new URLSearchParams(window.location.search);return p.get("shared")==="1"||p.get("shared")==="listing"||p.get("public")==="1"||!!p.get("listing")})();sb.auth.onAuthStateChange((event,session)=>{authUser=session?.user||null;if(event==="PASSWORD_RECOVERY"){passwordRecoveryPending=true;state.view="marketplace";render();return}if(passwordRecoveryPending){state.view="marketplace";render();return}if(!authUser){authProfile=null;state.rewardAdmin=[];state.verificationRequests=[];state.sellerPerformance={listings:0,approved:0,pending:0,rejected:0,views:0,chats:0,uniqueBuyers:0,recommendations:0};state.listingPerformance=[];state.featuredListings=[];}setTimeout(()=>{void (async()=>{if(passwordRecoveryPending)return;if(authUser){await loadProfile();await syncNewsroomAccess();await syncFavourites();await syncNotifications();await syncRewards();await syncSellerPerformance();await syncListingPerformance();await syncAdminRewards();await syncVerificationRequests();await syncComplianceQueue();await syncAdvertising();}await syncFeatured();await syncListings();if(authUser?.id)await startMarketplacePresence();else await stopMarketplacePresence();if(publicSharedLink){await ensureSharedListing();state.view="marketplace";}if(!$("#modalRoot")?.hasChildNodes())render();})().catch(error=>console.warn("HarvestHome auth-state sync failed:",error?.message||error));},0);});loadAuth();}else{render();}

})();
// HarvestHome responsive publish/moderation patch marker
// free countdown safety fix

/* Show the HarvestHome holiday greeting annually: 20 December–10 January
   using Nigeria time, independent of the visitor's device timezone. */
(function(){
  "use strict";
  var bannerId="hh-seasonal-holiday-greeting";
  function nigeriaDateParts(){
    try{
      var parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Lagos",year:"numeric",month:"numeric",day:"numeric"}).formatToParts(new Date());
      var values={};parts.forEach(function(part){if(part.type!=="literal")values[part.type]=Number(part.value)});
      return values;
    }catch(error){var now=new Date();return {year:now.getFullYear(),month:now.getMonth()+1,day:now.getDate()}}
  }
  function holidayCycle(){
    var date=nigeriaDateParts();
    if(date.month===12&&date.day>=20)return {active:true,year:date.year};
    if(date.month===1&&date.day<=10)return {active:true,year:date.year-1};
    return {active:false,year:date.year};
  }
  function mountHolidayGreeting(){
    var cycle=holidayCycle(),existing=document.getElementById(bannerId);
    if(!cycle.active){if(existing)existing.remove();return}
    // A tab-session dismissal replaces the old persistent flag, so an earlier
    // close action cannot hide the greeting on future visits.
    var dismissed=false;
    try{dismissed=sessionStorage.getItem("hh-holiday-greeting-dismissed-session")===String(cycle.year)}catch(error){}
    if(dismissed){if(existing)existing.remove();return}
    var app=document.getElementById("app");
    if(!app)return;
    var header=app.querySelector(".site-header");
    if(!existing){
      existing=document.createElement("aside");
      existing.id=bannerId;
      existing.className="hh-seasonal-banner";
      existing.setAttribute("role","region");
      existing.setAttribute("aria-label","HarvestHome Christmas and New Year greeting");
      existing.innerHTML='<div class="hh-seasonal-copy"><span class="hh-seasonal-kicker">Season of joy · gratitude · new beginnings</span><h2>Merry Christmas &amp; Happy New Year!</h2><p>From all of us at HarvestHome — thank you for growing with us. May the season bring peace, joy and fresh opportunities.</p></div><div class="hh-seasonal-emblem" aria-hidden="true">🎄</div><button class="hh-seasonal-close" type="button" aria-label="Close holiday greeting">×</button>';
      existing.querySelector(".hh-seasonal-close").addEventListener("click",function(){
        try{sessionStorage.setItem("hh-holiday-greeting-dismissed-session",String(cycle.year))}catch(error){}
        existing.remove();
      });
    }
    if(header){if(header.nextElementSibling!==existing)header.insertAdjacentElement("afterend",existing);}
    else if(app.firstElementChild!==existing)app.insertAdjacentElement("afterbegin",existing);
  }
  mountHolidayGreeting();
  // Observe the document, not only the initial #app node. The app renderer can
  // replace its root during navigation; observing the document lets the
  // seasonal greeting be mounted again after those full-root replacements.
  var holidayMountQueued=false;
  function queueHolidayGreetingMount(){
    if(holidayMountQueued)return;
    holidayMountQueued=true;
    var schedule=window.requestAnimationFrame||function(callback){return window.setTimeout(callback,0)};
    schedule(function(){holidayMountQueued=false;mountHolidayGreeting()});
  }
  var observer=new MutationObserver(queueHolidayGreetingMount);
  if(document.documentElement)observer.observe(document.documentElement,{childList:true,subtree:true});
  window.addEventListener("pageshow",mountHolidayGreeting);
  window.addEventListener("focus",mountHolidayGreeting);
  document.addEventListener("visibilitychange",function(){
    if(document.visibilityState==="visible")mountHolidayGreeting();
  });
})();

// Mark the app as initialized so later background errors never replace a live user screen.
window.__HARVESTHOME_APP_READY=true;
