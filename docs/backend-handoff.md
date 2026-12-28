# NextOwn client: backend handoff

For the backend team. This covers what the web client reads and sends on the live API, where it had to work around the OpenAPI document, and the questions still open.

Updated 2026-12-28, against the document pulled that day (`openapi/nextown.json`; the SDK is generated from it). It replaces the earlier handoff, which described the mock API.

## What runs on the live API

In production (`VITE_API_MODE=live`), everything below goes to the API. Nothing falls back to mock data.

| Area | Endpoints |
|---|---|
| Sign-in and account | `/auth/*`, `GET`/`PATCH /me`, account deletion |
| Catalog | `GET /cities`, `GET /categories` |
| Discovery | `GET /listings`, `/listings/suggest`, `/listings/:slugOrId`, `/users/:id`, `/users/:id/listings` |
| Selling and photos | `/me/listings`, `POST`/`PATCH`/`DELETE /listings`, publish, close, renew, `POST /media` |
| Offers | `/offers` and its actions, `/me/items` |
| Deals and reviews | `/transactions`, confirm, cancel, dispute, `/transactions/:id/reviews` |
| Reports | `POST /reports`, `GET /reports/reason-codes` |
| Messages | `/conversations`, `/conversations/:offerId`, its messages and read |
| Notifications | `GET /notifications`, `POST /notifications/:id/read` |

Some areas aren't on the server yet. They stay hidden in production, except "Saved", which shows as a labelled demo:
- the feed;
- promoted listings;
- meetings;
- blocks;
- appeals;
- My reviews and My reports;
- ratings;
- profile photos.

## How the client reads the contract

These are the places where the document leaves a choice, and what the client does.

- **Transport:**
  - The client calls same-origin `/api/v1`, and the Vercel rewrite (or the Vite proxy) forwards it, because CORS allows no origin for the app.
  - Session cookies are sent automatically. CSRF tokens come from the `X-CSRF-Token` and `X-Refresh-CSRF-Token` response headers and are held in memory only.
- **Errors:**
  - Every failure is read through one helper, so a code the client doesn't know becomes a sensible sentence.
  - The client acts on these codes: `ACCOUNT_NOT_FOUND`, `INVALID_CREDENTIALS`, `OTP_INVALID`, `OTP_EXPIRED`, `IDEMPOTENCY_KEY_REUSED`, `LISTING_NOT_FOUND`, `OFFER_NOT_FOUND`, `VALIDATION_ERROR` (with `field_errors`) and `RATE_LIMITED`.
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
  - The unread counts in the header are counted from `GET /notifications` and `GET /conversations`.
- **Listings:**
  - `ownershipDeclaration` is asked in the wizard as "Do you own this item?", with the answers "I own it" and "I'm selling it for the owner".
  - The second answer also sends `listedOnBehalfOfOwner: true`, and the listing page then says "Listed on behalf of the owner".
  - `ownershipConfirmed` is still sent.
- **Photos:**
  - The client re-encodes photos to WebP (JPEG on Safari) at up to 2048 px, and refuses anything still over 5 MB before upload.
  - It sends only `file` and `alt` to `POST /media`, and only `{ id, alt }` in listing photos.
- **Reports:** reasons come from `GET /reports/reason-codes`, worded the app's own way per code. A repeat report shows "You already reported this".

## Answered since the last handoff

Thank you. These are now used:
- the documented auth responses, and verify starting a session;
- `INVALID_CREDENTIALS`, `OTP_INVALID` and `OTP_EXPIRED`;
- the resend cooldown returning the current token;
- the full transaction detail, with people, confirmations, offer ID and status values;
- `GET /users/:id` working again;
- draft `condition` being null until chosen;
- the messaging and notification endpoints;
- the ownership fields.

## Open questions

Most important first.

1. **Deal details:** please type `agreementSnapshot`, `dispute` (including its case reference), `cancellation`, `meeting` and `payment`, with examples. The client reads them cautiously until then.
2. **Starting a conversation:** does `GET /conversations/:offerId` return (or create) the conversation for an offer that has no messages yet? The client opens a conversation straight from the offer.
3. **Notification targets:** please list the `entityType` values. For `MESSAGE`, is `entityId` the offer ID or the conversation ID? The client assumes the offer ID, since that's what the conversation endpoints take.
4. **Realtime:** what does `POST /realtime/…` return, and how does the client subscribe? Until then, the client polls: offers and deals every 30 s, an open thread every 5 s and the inbox every 30 s.
5. **Offer refusals:** please name the 409 codes for a stale version, an expired offer, an unavailable item and an existing open offer, with the open offer's ID in that last one. Does `POST /offers` refuse a second open offer from the same member on a listing?
6. **Profile photos:** `avatarId` can be set, but nothing returns a URL to show it with. Could people carry an `avatarUrl`? Photos stay hidden until then.
7. **Password reset still reveals registered emails.** An unknown email gets `challengeToken: null, resendAfterSeconds: 0`, while a known one gets a token and 60.
8. **Missing photos:** the server stands in `/brand/og-default.png`, a relative path that only works because our app ships that file, and it's a share banner rather than a photo. Please send no image, or an absolute placeholder. The client shows "Photo unavailable" for it.
9. **Message retries:** an `Idempotency-Key` (or a client message ID) on `POST …/messages` would make retries exact.
10. **Evidence photos:** disputes and reports take none. Is that planned?
11. **Live listings:** is editing a published listing planned, or is "close and list again" intended? Can a listing without Quick Sell expire, and be renewed without becoming Quick Sell?
12. **Error code list:** a list of codes would let the client word each one exactly.
13. **Test accounts:** two verified staging accounts (one with an ACTIVE listing) would let the client's smoke tests cover:
    - selling;
    - offers;
    - a whole deal;
    - capturing a real deal response for question 1.

## Deployment notes

- **Production:**
  - The build reads `VITE_API_MODE=live` from `.env.production`, and the Vercel rewrite forwards `/api/v1/*` to the API.
  - The rewrite in `vercel.json` points at **staging** (`nextown-server-60br.onrender.com`) today. Change it to the production API origin before launch.
- **Previews:** set `VITE_API_MODE=hybrid` in the Vercel project's Preview environment variables. Live areas then use the API, and the rest use the in-browser mock.
- **Build check:** `npm run check:prod` builds in live mode and fails if anything every first visit downloads contains the mock's sign-in or sample data.
