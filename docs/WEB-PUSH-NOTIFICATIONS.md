# HarvestHome Web Push Notifications

This feature adds optional browser push delivery on top of the existing in-app Supabase notifications. It does not replace the dashboard notification feed.

## Included
- Opt-in prompt for signed-in users only.
- Browser permission is requested only after the user taps **Enable notifications**.
- Push subscriptions are stored per user in `public.push_subscriptions` with owner-only RLS.
- The service worker displays notifications and opens HarvestHome when tapped.
- The `push-notify` Edge Function sends notifications for inserted rows in `public.notifications`.
- Expired browser subscriptions (HTTP 404/410) are removed.

## Required configuration before enabling in production

1. Generate a VAPID public/private key pair using a trusted Web Push VAPID generator or a local `web-push` CLI. Keep the private key secret; never commit it or put it in browser code.
2. In the deployed Supabase Edge Function secrets, set:
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `VAPID_SUBJECT=mailto:support@harvesthome.ng`
3. Add the VAPID **public** key only to the public HarvestHome config object in `Config.js` as `PUSH_VAPID_PUBLIC_KEY: "...`. Never add the private key or service-role key to Config.js.
4. Apply the migration `supabase/migrations/20261217090000_harvesthome_web_push_subscriptions.sql`.
5. Deploy `supabase/functions/push-notify`.
6. In Supabase Dashboard → Database → Webhooks, create a webhook for table `public.notifications`, event **INSERT**, destination **Supabase Edge Function** `push-notify`. Set the Authorization header to `Bearer <SUPABASE_SERVICE_ROLE_KEY>` and Content-Type to `application/json`. Keep the service-role value in the Dashboard only.
7. Test with a dedicated test account and a notification row. Confirm the phone receives one notification, tapping it opens HarvestHome, and another user's subscriptions are never returned.

## Browser notes
- Production must use HTTPS.
- Android Chrome and other compatible browsers can receive web push after permission is granted.
- On iPhone/iPad, web push requires a supported iOS/iPadOS version and the website added to the Home Screen.
- A browser permission set to Block must be changed in browser/site settings by the user.
- Users can disable notifications through their browser settings. This first release provides opt-in; a future account preference screen can add category-level controls and a one-tap unsubscribe action.

## Rollback
Remove/disable the Database Webhook first to stop delivery. Existing in-app notifications remain unchanged. The subscription table and service worker can remain without sending messages; no existing marketplace, authentication, chat, payment, or newsroom data is modified.
