# Facebook Messenger 1:1 assistant

Date: 2026-12-05. Size: a small project. Approved by the user.

## Why
The team wants to ask the AI about their own tasks from Facebook Messenger, as they already can on LINE and Telegram.

## Goal, non-goals
- **Goal:** a person who linked their account chats 1:1 with the team's Facebook Page. The bot answers from the tasks that person can see (at most 200), through the configured AI provider (`AI_PROVIDER`). It is read-only.
- **Non-goals:**
  - Group chats. Meta does not allow Page bots in Messenger groups, and the Groups API is closed.
  - Task notifications. The 24-hour messaging window rules them out.
  - People outside the app's roles. That needs App Review (Standard Access only for now).

## Facts from Meta's docs, read 2026-12-05
- **Verification GET:** query params `hub.mode=subscribe`, `hub.verify_token`, `hub.challenge`. Reply 200 with the challenge, or 403.
- **Signature:** header `X-Hub-Signature-256: sha256=<hex>`, the HMAC-SHA256 of the raw body keyed with the App Secret. Reply within 5 s.
- **Incoming body:** `object:"page"`, then `entry[].messaging[]`, each with `sender.id` (PSID), `message{mid,text,is_echo?}`, `postback{payload,referral?}` and `referral{ref,source,type}`.
- **Send API:** `POST https://graph.facebook.com/v27.0/me/messages` with `{recipient:{id}, messaging_type:"RESPONSE", message:{text}}`.
- **Link:** `m.me/<page>?ref=<code>`, where ref is alphanumeric plus `-_=`.
  - A new person's ref arrives on `postback.referral` after they tap Get Started.
  - In an existing thread it arrives as `messaging_referrals`, in `referral.ref`.
- **Subscriptions:** `messages`, `messaging_postbacks` and `messaging_referrals`.

## Design
1. **server/personalContext.ts:** `personalTaskContext(snapshot, taskflowUserId)` builds the JSON of visible tasks, moved out of lineAssistant so LINE and Facebook share it.
2. **server/facebookAssistant.ts:** the `facebookAssistant(env, { loadWorkspace, storageDir })` plugin.
   - `GET /api/facebook/webhook` handles verification.
   - `POST /api/facebook/webhook` checks the signature, answers 200 at once, and handles events in a queue per sender:
     - `referral.ref` or `postback.referral.ref` holding a pending code links the PSID. It writes `<workspace>.<hex user>.facebook.json` = `{psid}` and confirms.
     - A text message (not an echo) is answered through `askAi` with the same prompt as LINE 1:1, sent in chunks of up to 2000 characters. An unlinked sender gets a "link first" reply.
     - A Get Started postback without a ref gets a short greeting.
   - `POST /api/facebook/settings` is local-only and takes the `X-TaskFlow-Workspace` header plus `{userId, action}`:
     - `status` returns `{configured, botConfigured, pending}`.
     - `connect` returns `{url: https://m.me/<username or page id>?ref=<code>}`. The code is good for 10 minutes and the page name comes from `GET /me?fields=username,id`.
     - `clear` removes the link.
   - On start, it sets the Get Started button (`POST /me/messenger_profile`) and logs any failure.
   - The token is sent in the Authorization header and is never logged.
   - Env: `FACEBOOK_PAGE_ACCESS_TOKEN`, `FACEBOOK_APP_SECRET`, `FACEBOOK_VERIFY_TOKEN`.
3. **UI:** a "Facebook Messenger" card on the settings page, beside LINE and Telegram, with connect (opens the link), clear, and status polling.

## Calls made by Claude
- The Get Started button is set automatically.
- The page name for the link comes from the Graph API, falling back to the page id.
- Chunks are 2000 characters.
- Linking reuses the Telegram pattern (a pending code with a 10-minute expiry).
