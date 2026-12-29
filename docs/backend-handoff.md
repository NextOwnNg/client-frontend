# NextOwn client: backend handoff

For the backend team. This covers what the web client reads and sends on the live API, where it had to work around the OpenAPI document, and the questions still open.

Updated 2026-12-29, against the document pulled that day (`openapi/nextown.json`; the SDK is generated from it).

## What runs on the live API

In production (`VITE_API_MODE=live`), everything below goes to the API. Nothing falls back to mock data, and the in-browser mock isn't loaded at all.

| Area | Endpoints |
|---|---|
| Sign-in and account | `/auth/*`, `GET`/`PATCH /me` (including `avatarId`), account deletion |
| Catalog | `GET /cities`, `GET /categories` |
| Discovery | `GET /listings` (with `sort` and `city`), `/listings/suggest`, `/listings/:slugOrId`, `/users/:id`, `/users/:id/listings` |
| Selling and photos | `/me/listings`, `POST`/`PATCH`/`DELETE /listings`, publish, close, renew, `POST /media` |
| Offers | `/offers` and its actions, `/me/items` |
| Deals and reviews | `/transactions`, confirm, cancel, dispute, `/transactions/:id/reviews` |
| Reports | `POST /reports`, `GET /reports/reason-codes` |
| Messages | `/conversations`, `/conversations/:offerId`, its messages and read |
| Notifications | `GET /notifications`, `/notifications/counts`, `POST /notifications/:id/read`, `/notifications/read-all`, `GET`/`PATCH /notifications/preferences` |
| Saved | `GET /saved/ids`, `/saved/listings`, `/saved/posts`; `PUT`/`DELETE /saved/{kind}/{id}` |
| Feed | `GET /feed`, `/feed/:id`, `/feed/:id/comments`; `POST /feed`, `/feed/:id/comments` |
| Blocks | `GET /me/blocks`; `PUT`/`DELETE /me/blocks/:userId` |

Some areas have no server endpoints yet. They stay hidden in production:
- promoted listings;
- meetings;
- appeals;
- My reviews and My reports;
- ratings.

## How the client reads the contract

These are the places where the document leaves a choice, and what the client does.

- **Transport:**
  - The client calls same-origin `/api/v1`, and the Vercel rewrite (or the Vite proxy) forwards it, because CORS allows no origin for the app.
  - Session cookies are sent automatically. CSRF tokens come from the `X-CSRF-Token` and `X-Refresh-CSRF-Token` response headers and are held in memory only.
- **Errors:**
  - Every failure is read through one helper, so a code the client doesn't know becomes a sensible sentence.
  - The client acts on these codes: `ACCOUNT_NOT_FOUND`, `INVALID_CREDENTIALS`, `OTP_INVALID`, `OTP_EXPIRED`, `IDEMPOTENCY_KEY_REUSED`, `LISTING_NOT_FOUND`, `OFFER_NOT_FOUND`, `VALIDATION_ERROR` (with `field_errors`) and `RATE_LIMITED`.
- **Undocumented responses:** where the document describes no body, the client reads the response through a tolerant reader and falls back safely. It logs the shape once in development.
- **Refusals without a reason:**
  - Offer and deal writes can be refused with a generic 409 (or a 403). The client then rereads the offer or deal and explains from what it finds: the terms changed, it expired, the item is no longer available, or it closed.
  - A refused new offer rereads the member's offers, the listing and the chosen item.
- **Idempotency:**
  - Every offer write sends an `Idempotency-Key` (a UUID), created once per action and reused on retry.
  - When an answer is lost (a timeout or a 5xx), the client rereads before letting the person try again.
- **Deals:**
  - The deal comes from `TransactionDetailDto`. The reader's side comes from the signed-in member's ID.
  - `agreementSnapshot`, `dispute` and `meeting` are typed only as `object` and have no example. The client reads them through tolerant schemas. When the snapshot can't be read, the terms come from the accepted offer.
  - Every change sends `expectedVersion`.
- **Messages:**
  - Conversations are keyed by offer ID, in the app's addresses too (`/messages/:offerId`). Messages are text only.
  - The client shows the offer's versions as cards in the thread, built from the offer.
  - There's no client message ID, so before retrying a message the client rereads the thread to avoid sending it twice.
- **Notifications:**
  - Links come from `entityType` and `entityId`: `offer`, `transaction` and `conversation` open their pages.
  - `listing` opens the seller's own My listings, since the alert doesn't say what state the listing is in.
  - **Counts:** the header badges read `GET /notifications/counts` as `{ notifications, messages }` (or `unreadNotifications`/`unreadMessages`). If the shape is anything else, the client counts from `GET /notifications` and `GET /conversations`.
  - "Mark all read" is one `POST /notifications/read-all`.
  - **Preferences:** Settings shows one row per type, with "In the app" and "By email". A change sends the whole list.
- **Listings:**
  - `ownershipDeclaration` is asked in the wizard as "Do you own this item?", with the answers "I own it" and "I'm selling it for the owner". The second answer also sends `listedOnBehalfOfOwner: true`.
  - Explore sorts by `recent`, `price_low` or `price_high`. The city filter, shown only when there's more than one city, sends `city=id1,id2`.
- **Profile photos:**
  - People show `avatarUrl` when it's a non-empty string. An image that fails to load (an expired signed URL) shows initials.
  - `GET /me` has only `avatarId`, so Settings shows the member's own photo from their public profile (`GET /users/:id`). A new photo is sent as `avatarId` on `PATCH /me`.
- **Photos:**
  - The client re-encodes photos to WebP (JPEG on Safari) at up to 2048 px, and refuses anything still over 5 MB before upload.
  - It sends only `file` and `alt` to `POST /media`, and only `{ id, alt }` in listing photos.
- **Saved:**
  - `{kind}` is sent as `listing` or `post`.
  - `PUT` and `DELETE` are read as having no body: the client rereads `GET /saved/ids` afterwards.
  - The Listings tab joins `GET /saved/listings` to the saved IDs. A saved ID the server doesn't return shows as "no longer available", so the member can remove it.
- **Feed:**
  - **Pages:** `GET /feed` is read as `{ items, nextCursor, total }`, which is what staging sends. A bare list (what the document says) counts as one page with no more to load. `cursor` is sent only when there is one.
  - **Authors:** read from `FeedAuthorDto`. A photo is shown if one is ever added there.
- **Blocks:**
  - `GET /me/blocks` is read as a list (or `{ items }`) of blocks. The person may be flat or under `user`/`blockedUser`, as `id`/`userId`, with `blockedAt`/`createdAt`.
  - `PUT` and `DELETE` are read as having no body. Blocking then rereads the list, chats, offers, the feed and listings.
- **Reports:**
  - **Reasons** come from `GET /reports/reason-codes`, worded the app's own way per code. A repeat report shows "You already reported this".
  - **Posts** are reported as `targetType: 'feed'`.
  - **Comments** have no target, so a comment is reported as its post. The description starts with `About this comment: “…”`, followed by what the member wrote.
  - **Blocking alongside a report** is a separate `PUT /me/blocks/:userId`, sent after the report.

## Answered since the last handoff

Thank you. These are now used:
- the documented auth responses, and verify starting a session;
- `INVALID_CREDENTIALS`, `OTP_INVALID` and `OTP_EXPIRED`;
- the resend cooldown returning the current token;
- the full transaction detail, with people, confirmations, offer ID and status values;
- `GET /users/:id` working again;
- draft `condition` being null until chosen;
- the messaging and notification endpoints;
- the ownership fields;
- `avatarUrl` on people;
- saved, the feed, blocks, notification counts, mark all read and preferences;
- price sorting and the city filter.

## Open questions

Most important first.

1. **Deal details:** please type `agreementSnapshot`, `dispute` (including its case reference), `cancellation`, `meeting` and `payment`, with examples. The client reads them cautiously until then.
2. **Undocumented responses:** please describe:
   - `GET /notifications/counts`;
   - `GET /me/blocks`;
   - `POST /notifications/read-all`;
   - `PUT`/`DELETE /me/blocks/:userId` and `/saved/{kind}/{id}`.
3. **Saved kinds:** which values does `{kind}` take? The client sends `listing` and `post`.
4. **Feed page shape:** `GET /feed` returns `{ items, nextCursor, total }` on staging, but the document says a bare list. `cursor` is marked required, but the call works without it. Which is right?
5. **Comment reports:** could `POST /reports` take a comment target (or a comment ID alongside `feed`)? Moderators now see the post, with the comment quoted in the description.
6. **Starting a conversation:** does `GET /conversations/:offerId` return (or create) the conversation for an offer that has no messages yet? The client opens a conversation straight from the offer.
7. **Notification targets:** please list the `entityType` values, including feed posts and comments. For `MESSAGE`, is `entityId` the offer ID or the conversation ID? The client assumes the offer ID, since that's what the conversation endpoints take.
8. **Photos:**
   - Could `GET /me` carry `avatarUrl`? Settings reads the member's photo from their public profile meanwhile.
   - Could `FeedAuthorDto` carry `avatarUrl`, so posts and comments show photos?
9. **Realtime:** what does `POST /realtime/…` return, and how does the client subscribe? Until then, the client polls:
   - offers and deals every 30 s;
   - an open thread every 5 s;
   - the inbox and the header counts every 30 s.
10. **Offer refusals:** please name the 409 codes for:
    - a stale version;
    - an expired offer;
    - an unavailable item;
    - an existing open offer, with the open offer's ID.

    Does `POST /offers` refuse a second open offer from the same member on a listing?
11. **Password reset still reveals registered emails.** An unknown email gets `challengeToken: null, resendAfterSeconds: 0`, while a known one gets a token and 60.
12. **Missing photos:** the server stands in `/brand/og-default.png`. That's a relative path, which only works because our app ships that file, and it's a share banner rather than a photo. Please send no image, or an absolute placeholder. The client shows "Photo unavailable" for it.
13. **Message retries:** an `Idempotency-Key` (or a client message ID) on `POST …/messages` would make retries exact.
14. **Evidence photos:** disputes and reports take none. Is that planned?
15. **Live listings:** is editing a published listing planned, or is "close and list again" intended? Can a listing without Quick Sell expire, and be renewed without becoming Quick Sell?
16. **Error code list:** a list of codes would let the client word each one exactly.
17. **Cities:** the document now requires `version` on cities, areas and categories, but staging's `GET /cities` doesn't send it yet. The client doesn't use it.
18. **Test accounts:** two verified staging accounts (one with an ACTIVE listing) would let the client's smoke tests cover:
    - selling, offers and a whole deal;
    - saving, blocking, posting and commenting;
    - capturing the real responses for questions 1–3.

## Deployment notes

- **Production:**
  - The build reads `VITE_API_MODE=live` from `.env.production`, and the Vercel rewrite forwards `/api/v1/*` to the API.
  - The rewrite in `vercel.json` points at **staging** (`nextown-server-60br.onrender.com`) today. Change it to the production API origin before launch.
- **Previews:** in the Vercel project's Preview environment variables, set:
  - `VITE_API_MODE=hybrid`: the areas above then use the API, and the hidden ones use the in-browser mock;
  - `VITE_API_KEEP_AWAKE=true`: the app pings `GET /health/ready` as it opens and `GET /health` every 10 minutes while a tab is visible, so staging doesn't fall asleep mid-session. `npm run dev` does the same locally (`.env.development`). Production leaves it off.
- **Build check:** `npm run check:prod` builds in live mode and fails if anything every first visit downloads contains the mock's sign-in or sample data.
