import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors={
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Content-Type":"application/json"
};

serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
  try{
    const url=new URL(req.url);
    const ref=url.searchParams.get('reference')||url.searchParams.get('trxref')||'';
    if(!ref)throw new Error('Reference is required');

    const auth=req.headers.get('Authorization')||'';
    const userClient=createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      {global:{headers:{Authorization:auth}}}
    );
    const {data:{user}}=await userClient.auth.getUser();
    if(!user)return new Response(JSON.stringify({error:'Sign in required.'}),{status:401,headers:cors});

    const secret=Deno.env.get('PAYSTACK_SECRET_KEY');
    if(!secret)throw new Error('PAYSTACK_SECRET_KEY is not configured');

    const serviceClient=createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Verify with Paystack first. This lets us use Paystack's canonical
    // transaction reference even if the browser returned trxref/reference differently.
    const response=await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`,
      {headers:{Authorization:`Bearer ${secret}`}}
    );
    const result=await response.json();
    if(!response.ok||!result.status)throw new Error(result.message||'Verification failed');

    const transaction=result.data;
    const canonicalRef=String(transaction.reference||ref);
    const transactionAmount=Number(transaction.amount||0);
    const transactionCurrency=String(transaction.currency||'NGN').toUpperCase();

    if(transaction.metadata?.user_id&&String(transaction.metadata.user_id)!==String(user.id)){
      throw new Error('This payment belongs to a different HarvestHome account');
    }

    let {data:payment,error:paymentError}=await serviceClient
      .from('payments')
      .select('id,user_id,listing_id,seller_id,partner_store_id,service,amount,currency,reference,status,created_at')
      .eq('reference',canonicalRef)
      .eq('user_id',user.id)
      .maybeSingle();
    if(paymentError)throw paymentError;

    // If the callback reference was valid at Paystack but the local record
    // used a different reference, safely recover only when there is exactly
    // one recent matching initialized/success payment for this account.
    if(!payment){
      const {data:candidates,error:candidateError}=await serviceClient
        .from('payments')
        .select('id,user_id,listing_id,seller_id,partner_store_id,service,amount,currency,reference,status,created_at')
        .eq('user_id',user.id)
        .in('status',['initialized','success'])
        .eq('amount',transactionAmount)
        .eq('currency',transactionCurrency)
        .gte('created_at',new Date(Date.now()-24*60*60*1000).toISOString())
        .order('created_at',{ascending:false})
        .limit(2);
      if(candidateError)throw candidateError;
      if((candidates||[]).length===1)payment=candidates[0];
    }
    if(!payment){
      const service=String(transaction.metadata?.service||'');
      const metadataUserId=String(transaction.metadata?.user_id||'');
      const metadataListingId=transaction.metadata?.listing_id?String(transaction.metadata.listing_id):null;
      const metadataStoreId=transaction.metadata?.partner_store_id?String(transaction.metadata.partner_store_id):null;
      const fixedPrices:Record<string,number>={featured:115000,featured_7:115000,featured_14:215000,featured_30:415000,lifetime_listing:815000,verification:500000,pro:1000000,verified_pro:25000000,partner_store_annual:1500000};
      if(metadataUserId!==String(user.id))throw new Error('This payment is not linked to your HarvestHome account');
      if(!fixedPrices[service]||fixedPrices[service]!==transactionAmount)throw new Error('This Paystack transaction does not match a valid HarvestHome service');
      if(service==='partner_store_annual'){
        if(!metadataStoreId)throw new Error('This payment is missing its Partner Store reference');
        const {data:store,error:storeError}=await serviceClient.from('partner_storefronts')
          .select('id,seller_id,is_published,agreement_confirmed,partner_submission_status,removed_at')
          .eq('id',metadataStoreId).eq('seller_id',user.id).maybeSingle();
        if(storeError)throw storeError;
        if(!store||!store.is_published||!store.agreement_confirmed||store.partner_submission_status!=='published'||store.removed_at)
          throw new Error('The Partner Store linked to this payment is not eligible');
        const {data:created,error:insertError}=await serviceClient.from('payments').insert({
          user_id:user.id,seller_id:user.id,partner_store_id:store.id,reference:canonicalRef,
          service,amount:transactionAmount,currency:transactionCurrency,status:'initialized'
        }).select('id,user_id,listing_id,seller_id,partner_store_id,service,amount,currency,reference,status,created_at').single();
        if(insertError)throw insertError;
        payment=created;
      }else{
      if(!metadataListingId)throw new Error('This payment is missing its HarvestHome listing reference');
      const {data:listing,error:listingError}=await serviceClient.from('listings')
        .select('id,seller_id,status,title').eq('id',metadataListingId).eq('seller_id',user.id).maybeSingle();
      if(listingError)throw listingError;
      if(!listing)throw new Error('The listing linked to this payment could not be verified');
      const {data:created,error:insertError}=await serviceClient.from('payments').insert({
        user_id:user.id,
        listing_id:listing.id,
        seller_id:listing.seller_id,
        reference:canonicalRef,
        service,
        amount:transactionAmount,
        currency:transactionCurrency,
        status:'initialized'
      }).select('id,user_id,listing_id,seller_id,partner_store_id,service,amount,currency,reference,status,created_at').single();
      if(insertError)throw insertError;
      payment=created;
      }
    }

    const expectedAmount=Number(payment.amount||0);
    if(transactionAmount!==expectedAmount)throw new Error('Payment amount does not match the HarvestHome payment request');
    if(transactionCurrency!==String(payment.currency||'NGN').toUpperCase())throw new Error('Payment currency does not match the HarvestHome payment request');

    const status=transaction.status||'failed';
    const paidAt=status==='success'?(transaction.paid_at||new Date().toISOString()):null;

    const {error:updateError}=await serviceClient
      .from('payments')
      .update({status,paid_at:paidAt})
      .eq('id',payment.id);
    if(updateError)throw updateError;

    let activation:any=null;
    let activationError:string|null=null;
    if(status==='success'){
      try{
        const service=String(payment.service||'');
        if(service.startsWith('featured')){
          const days=service==='featured_14'?14:service==='featured_30'?30:7;
          if(!payment.listing_id)throw new Error('Featured payment is missing its listing reference');
          const {data:listing,error:listingError}=await serviceClient
            .from('listings').select('id,seller_id,status,compliance_status')
            .eq('id',payment.listing_id).eq('seller_id',user.id).maybeSingle();
          if(listingError)throw listingError;
          if(!listing||listing.status==='deleted')throw new Error('Listing is not available for this Featured payment');
          if(!['not_required','approved'].includes(String(listing.compliance_status||'not_required'))){
            // Keep the verified payment intact. The compliance review RPC will
            // activate this exact successful payment after all current evidence is approved.
            activation={activated:false,pending_compliance:true,compliance_status:listing.compliance_status||'pending',reference:canonicalRef,service,days};
          }else{
            const plan='featured_'+days;
            const {error:listingUpdateError}=await serviceClient.from('listings').update({
              publication_plan:plan,publish_expires_at:null,status:'approved',updated_at:new Date().toISOString()
            }).eq('id',listing.id).eq('seller_id',user.id);
            if(listingUpdateError)throw listingUpdateError;

            const endAt=new Date(Date.now()+days*24*60*60*1000).toISOString();
            const {error:featuredError}=await serviceClient.from('featured_listings').upsert({
              listing_id:listing.id,
              starts_at:new Date().toISOString(),
              ends_at:endAt,
              created_by:user.id,
              source_payment_id:payment.id,
              activation_pending:false
            },{onConflict:'listing_id'});
            if(featuredError)throw featuredError;

            const {error:paymentUpdateError}=await serviceClient.from('payments').update({activated_at:new Date().toISOString()}).eq('id',payment.id);
            if(paymentUpdateError)throw paymentUpdateError;
            activation={activated:true,pending_approval:false,reference:canonicalRef,service,days,ends_at:endAt};
          }
        }else if(service==='pro'){
          const end=new Date(Date.now()+30*24*60*60*1000).toISOString();
          const {data:existing,error:existingError}=await serviceClient.from('professional_seller_subscriptions')
            .select('id,ends_at,status').eq('payment_id',payment.id).maybeSingle();
          if(existingError)throw existingError;
          if(existing) activation={active:true,permanent:false,ends_at:existing.ends_at,already_activated:true};
          else{
            const {error:insertError}=await serviceClient.from('professional_seller_subscriptions').insert({
              user_id:user.id,payment_id:payment.id,starts_at:new Date().toISOString(),ends_at:end,status:'active',updated_at:new Date().toISOString()
            });
            if(insertError)throw insertError;
            const {error:paymentUpdateError}=await serviceClient.from('payments').update({activated_at:new Date().toISOString()}).eq('id',payment.id);
            if(paymentUpdateError)throw paymentUpdateError;
            activation={active:true,permanent:false,ends_at:end,already_activated:false};
          }
        }else if(service==='verified_pro'){
          const end='9999-12-31T23:59:59Z';
          const {data:existing,error:existingError}=await serviceClient.from('professional_seller_subscriptions')
            .select('id,ends_at,status').eq('payment_id',payment.id).maybeSingle();
          if(existingError)throw existingError;
          if(!existing){
            const {error:insertError}=await serviceClient.from('professional_seller_subscriptions').insert({
              user_id:user.id,payment_id:payment.id,starts_at:new Date().toISOString(),ends_at:end,status:'active',updated_at:new Date().toISOString()
            });
            if(insertError)throw insertError;
          }
          // The profiles trigger protects the verified field. Use a
          // transaction-local flag so this trusted payment activation can
          // update only the verified field without weakening normal RLS.
          await serviceClient.rpc('activate_paid_verified_professional_seller',{p_reference:canonicalRef});
          const {error:paymentUpdateError}=await serviceClient.from('payments').update({activated_at:new Date().toISOString()}).eq('id',payment.id);
          if(paymentUpdateError)throw paymentUpdateError;
          activation={active:true,permanent:true,already_activated:!!existing,ends_at:end};
        }else if(service==='verification'){
          // Run verification activation entirely server-side. The activation
          // function sets its transaction-local trusted flag before updating
          // the protected profile. Do not rely on the browser JWT for this.
          const a=await serviceClient.rpc('submit_paid_seller_verification',{p_reference:canonicalRef});
          if(a.error)throw a.error;
          activation=a.data;
        }
        else if(service==='lifetime_listing'){
          const a=await userClient.rpc('activate_paid_lifetime_listing',{p_reference:canonicalRef});
          if(a.error)throw a.error;
          activation=a.data;
        }
        else if(service==='partner_store_annual'){
          if(!payment.partner_store_id)throw new Error('Partner Store payment is missing its store reference');
          const {data:store,error:storeError}=await serviceClient.from('partner_storefronts')
            .select('id,seller_id,business_name,is_published,agreement_confirmed,partner_submission_status,removed_at')
            .eq('id',payment.partner_store_id).eq('seller_id',user.id).maybeSingle();
          if(storeError)throw storeError;
          if(!store||!store.is_published||!store.agreement_confirmed||store.partner_submission_status!=='published'||store.removed_at)
            throw new Error('The Partner Store is no longer eligible for subscription activation');
          const {data:existing,error:existingError}=await serviceClient.from('partner_store_subscriptions')
            .select('id,starts_at,ends_at,status').eq('payment_id',payment.id).maybeSingle();
          if(existingError)throw existingError;
          if(existing){
            activation={active:existing.status==='active'&&new Date(existing.ends_at).getTime()>Date.now(),already_activated:true,ends_at:existing.ends_at};
          }else{
            const {data:latest,error:latestError}=await serviceClient.from('partner_store_subscriptions')
              .select('ends_at').eq('storefront_id',store.id).order('ends_at',{ascending:false}).limit(1).maybeSingle();
            if(latestError)throw latestError;
            const now=new Date();
            const priorEnd=latest?.ends_at?new Date(latest.ends_at):now;
            const startsAt=priorEnd.getTime()>now.getTime()?priorEnd:now;
            const endsAt=new Date(startsAt);
            endsAt.setUTCFullYear(endsAt.getUTCFullYear()+1);
            const {error:subError}=await serviceClient.from('partner_store_subscriptions').upsert({
              storefront_id:store.id,seller_id:user.id,payment_id:payment.id,
              starts_at:startsAt.toISOString(),ends_at:endsAt.toISOString(),status:'active'
            },{onConflict:'payment_id',ignoreDuplicates:true});
            if(subError)throw subError;
            const {error:paymentUpdateError}=await serviceClient.from('payments').update({activated_at:new Date().toISOString()}).eq('id',payment.id);
            if(paymentUpdateError)throw paymentUpdateError;
            activation={active:true,already_activated:false,starts_at:startsAt.toISOString(),ends_at:endsAt.toISOString()};
          }
        }
      }catch(e){
        activationError=e instanceof Error?e.message:String(e);
        console.warn('Paid service activation failed:',activationError);
      }

      const listingTitle=transaction.metadata?.listing_title||null;
      const listingText=listingTitle?' for "'+listingTitle+'"':'';
      const isLifetimeListing=payment.service==='lifetime_listing';
      const isPartnerStore=payment.service==='partner_store_annual';
      const pendingCompliance=activation?.pending_compliance===true;
      const message=pendingCompliance
        ?'Your payment was verified successfully. This listing needs supporting-document review before publication and Featured activation. Your successful payment is محفوظ and will be activated after HarvestHome approves the required documents. You do not need to pay again. Reference: '+transaction.reference+'.'
        :isPartnerStore
        ?(activationError?'Your ₦15,000 Partner Store payment was successful, but activation needs attention. Please contact support@harvesthome.ng with reference '+transaction.reference+'.':'Your Partner Store annual subscription is active for 12 months. This covers listings displayed on your Partner Store only; your ordinary marketplace listing privileges and paid services are unchanged. Reference: '+transaction.reference+'.')
        :isLifetimeListing
        ?(activation?.pending_compliance?'Your Lifetime Listing payment was successful, but required supporting-document review must finish before activation. Your payment is safe; no second payment is needed. Reference: '+transaction.reference+'.':activationError?'Your Lifetime Listing payment was successful'+listingText+', but activation needs attention. Please contact support@harvesthome.ng with reference '+transaction.reference+'.':'Your listing'+listingText+' is now a Lifetime Listing. This was a one-time payment with no recurring renewal. Annual policy review applies. Reference: '+transaction.reference+'.')
        :'Payment successful'+listingText+'. Amount: '+(transactionAmount/100)+' '+(transaction.currency||payment.currency||'NGN')+'. Reference: '+transaction.reference+'.';
      const {error:notificationError}=await serviceClient.from('notifications').insert({
        user_id:payment.seller_id||payment.user_id,type:'payment_success',title:pendingCompliance?'Payment received — documents pending':isPartnerStore&&!activationError?'Partner Store subscription activated':isLifetimeListing&&!activationError?'Lifetime Listing activated':'Payment successful',message,
        listing_id:payment.listing_id||null
      });
      if(notificationError)console.warn('Payment notification failed',notificationError.message);
    }

    return new Response(JSON.stringify({
      success:status==='success',
      status,
      reference:transaction.reference,
      amount:transactionAmount,
      currency:transaction.currency||payment.currency,
      service:payment.service,
      partner_store_id:payment.partner_store_id||null,
      listing_id:payment.listing_id||null,
      activation,
      activation_error:activationError
    }),{headers:cors});
  }catch(e){
    return new Response(JSON.stringify({error:e instanceof Error?e.message:'Verification failed'}),{status:400,headers:cors});
  }
});