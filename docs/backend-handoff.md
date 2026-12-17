# NextOwn client: backend handoff

This document is for the backend team. It lists every endpoint the web client calls today, as the mock API answers them. The mock API is MSW, in `src/mocks`. It ends with the questions the client needs answered before the mock can be switched off.

The mock follows the PRD contract (§7, §9). Switching to the real API should only change `VITE_API_BASE_URL`. Where the mock had to guess, the guess is listed under [Open contract questions](#open-contract-questions).

**Sources of truth:**
- Types: `src/types/api.ts`. Every request and response below uses these names.
- Behaviour: `src/mocks/handlers/*.ts` and `src/mocks/db/*.ts`.
- Executable examples: `src/mocks/mock-*.test.ts`, about 150 tests.

## Conventions

- **Session:** an HttpOnly cookie set by `POST /auth/login`, `POST /auth/email/verify` or `POST /auth/password/reset`. The client sends `withCredentials` and never reads a token.
- **Sign-in:** email and password. One-time codes go by email only: to confirm a new account's email, and to reset a password. Phone numbers are a required contact detail collected during onboarding, and they are never verified.
- **Money:** integer kobo (`cashKobo`, `askingKobo`). Times are ISO 8601 UTC strings. The client shows them in West Africa Time.
- **Errors:** every failure returns `{ code, message, field_errors?, details?, retry_after_seconds? }`.
  - The client reads errors only through `src/lib/api/error-message.ts`, so new codes degrade to a sensible sentence.
  - `field_errors` keys match request field names. Nested category fields use `categoryFields.<id>`.
- **Retries:** the client does not retry 4xx responses.
- **Idempotency:**
  - These writes send an `Idempotency-Key` header:
    - `POST /offers`;
    - `/offers/:id/{counter,accept,decline,withdraw}`;
    - every `/transactions/:id/*` write.
  - A repeated key must replay the first response, status included.
  - When a response is lost, the client re-reads the resource and never sends a second offer (QA-21).
- **Pagination:** `{ items, nextCursor, total? }`. The cursor is opaque to the client.
- **Not found and private look the same:**
  - Someone else's private resource (an offer, deal, conversation or report target) returns 404, never 403.
  - The client says "couldn't find" for both, so nothing is revealed (QA-16).

### Error codes the client acts on

| Code | Status | What the client does |
| :--- | :--- | :--- |
| `VALIDATION_ERROR` | 422 | Shows `field_errors` beside the fields, or else the message |
| `AUTH_REQUIRED` | 401 | Opens the session-expired sheet. The draft is kept. |
| `FORBIDDEN` | 403 | Shows "Your account can't do this right now." |
| `ACCOUNT_RESTRICTED` | 403 | Same, and the restricted banner explains why |
| `BLOCKED` | 403 | Shows "You can't message or make offers with this person." It never says who blocked whom. |
| `NOT_FOUND` | 404 | Shows a "couldn't find" state |
| `ITEM_UNAVAILABLE` | 409 | Offer composer: "This item is no longer available. Your offer was not sent." The draft is kept. |
| `OFFER_EXISTS` | 409 | Links to `details.offerId` |
| `STALE_OFFER_VERSION` | 409 | Re-reads the offer and shows the latest version |
| `OFFER_EXPIRED` | 409 | Shows the expired state |
| `INVALID_STATE` | 409 | Re-reads the resource and shows the message |
| `DUPLICATE_ITEM` | 409 | Wizard: links to the existing listing |
| `ALREADY_SHARED`, `ALREADY_REVIEWED`, `REVIEW_NOT_ELIGIBLE` | 409 | Shows the message |
| `APPEAL_EXISTS`, `NOT_RESTRICTED` | 409 | Appeal page: re-reads `/me` and shows the appeal's status |
| `RATE_LIMITED` | 429 | Shows "Wait N minutes", from `retry_after_seconds` or the `Retry-After` header |
| `INVALID_CREDENTIALS` | 401 | Sign in: "That email and password don't match." The same answer for an unknown email and a wrong password. |
| `EMAIL_UNVERIFIED` | 403 | Sign in, only after a correct password: the client calls `POST /auth/email/resend` and opens the code step |
| `OTP_INVALID`, `OTP_EXPIRED` | 422 | Shown on the code field |
| `UNSUPPORTED_FORMAT`, `FILE_TOO_LARGE` | 415, 413 | Shown on the photo tile |
| `SERVER_ERROR` | 5xx | Shows "Something went wrong on our side", and reads are retried |

## Endpoints

Paths are relative to the API base. "Member" means a session is required; a request without one gets 401.

### Auth and account

| Method and path | Request | Response |
| :--- | :--- | :--- |
| `POST /auth/signup` | `{ email, password }`. The client lowercases and trims the email. The password is 8 to 128 characters. | 202 `{ resendAfterSeconds: 60 }` and emails a 6-digit code. 422 with `field_errors.email` or `field_errors.password`. 429 with `Retry-After`. The response must not reveal whether the email has an account (FE-AUT-03): for an existing account, answer the same way and email its owner instead. |
| `POST /auth/email/resend` | `{ email }` | 202 `{ resendAfterSeconds }`, the same for any email. 429 with `Retry-After`. |
| `POST /auth/email/verify` | `{ email, code }` | 200 `{ user: Me, isNew }` and sets the cookie. 422 `OTP_INVALID` or `OTP_EXPIRED`, and 429 when locked after 5 wrong tries. |
| `POST /auth/login` | `{ email, password }` | 200 `{ user: Me }` and sets the cookie. 401 `INVALID_CREDENTIALS`. 403 `EMAIL_UNVERIFIED` (only after a correct password). 429 after repeated failures. |
| `POST /auth/password/forgot` | `{ email }` | 202 `{ resendAfterSeconds }`, the same for any email (FE-AUT-03). Emails a 6-digit code if the email has a confirmed account. 429 with `Retry-After`. |
| `POST /auth/password/reset` | `{ email, code, password }` | 200 `{ user: Me }`, sets the cookie and signs the person in. 422 `OTP_INVALID`, `OTP_EXPIRED` or `field_errors.password`. 429 when locked. |
| `POST /auth/logout` | none | 204 |
| `GET /me` | none | `Me`, including `email`, `phoneLast4` (null until onboarding), `appeal?`, `avatarUrl?` and `restricted`. A guest gets 401, which the client treats as "guest". |
| `PATCH /me` | `MeUpdate`: `displayName`, `phone` (`+234…`, unverified), `areaId`, `interests`, `marketingOptIn`, `acceptTerms { version, adult }` and `avatarId: string \| null`. Onboarding sends `phone` with `acceptTerms`; without a phone on the account, `acceptTerms` is refused with `field_errors.phone`. | `Me` |
| `POST /me/delete-request` | none | 202 `{ reference, requestedAt }`. Repeating it returns the same request. |
| `POST /me/appeal` | `{ message }` (20 to 2000 characters) | 201 `Appeal { caseRef, status, createdAt }`. 409 `NOT_RESTRICTED`, or `APPEAL_EXISTS` with `details.appeal`. |
| `GET /config` | none | `RuntimeConfig`: city, areas, categories with their fields, offer lifetime, Quick Sell options, reservation days and photo limits |

### Listings and discovery

| Method and path | Request | Response |
| :--- | :--- | :--- |
| `GET /listings` | Query: `q`, `category`, `area`, `mode` (a list: `CASH`, `SWAP`, `QUICK_SELL`), `condition` (a list), `price_min` and `price_max` in naira, `sort=recent`, `cursor` | `Paginated<ListingSummary>`. Active listings only. |
| `GET /listings/suggest?q=` | none | Up to 6 `ListingSuggestion` |
| `GET /listings/:slugOrId` | none | `ListingDetail`. A removed listing is stripped to generic fields. For a member, it includes `viewer: { blockedSeller }`. |
| `GET /users/:id` | none | `PublicProfile`, with no email, no phone number and no exact location. The trust flag is `emailConfirmed` (it was `phoneConfirmed`). |
| `GET /users/:id/listings` | none | `Paginated<ListingSummary>`, active listings only |
| `GET /me/listings`, `GET /me/listings/:id` | none | `OwnListing[]` and `OwnListing`, in every status, each with `review` (see [Listing review](#listing-review-the-sellers-side)) |
| `POST /listings` | `Partial<ListingInput>` | 201 `OwnListing` (a draft) |
| `PATCH /listings/:id` | `Partial<ListingInput>` | `OwnListing`. Published listings are validated as a whole. |
| `DELETE /listings/:id` | none | 204, for drafts only |
| `POST /listings/:id/publish` | none | `OwnListing` with status `ACTIVE` or `PENDING_REVIEW`. A draft sent back for changes always goes to `PENDING_REVIEW`, as a resubmission. 422 with `field_errors`, or 409 `DUPLICATE_ITEM`. |
| `POST /listings/:id/close` | none | `OwnListing` |
| `POST /listings/:id/renew` | `{ quickSellHours: number \| null }` | `OwnListing`, for expired listings only |
| `POST /media` | multipart `file` (JPG, PNG or WebP, up to 10 MB) | 201 `MediaRef { id, url, alt, width, height }` |

### Offers and deals

| Method and path | Request | Response |
| :--- | :--- | :--- |
| `GET /offers`, `GET /offers/:id` | none | `Offer[]` and `Offer`, from the viewer's side (`viewerRole`, `turnUserId`) |
| `POST /offers` (idempotent) | `NewOffer { listingId, mode, offeredItemId, cashKobo, cashDirection, note }` | 201 `Offer`. 409 `ITEM_UNAVAILABLE` or `OFFER_EXISTS`, and 403 `BLOCKED`. |
| `POST /offers/:id/counter` (idempotent) | `OfferTerms` and `expectedVersionId` | `Offer`. 409 `STALE_OFFER_VERSION`. |
| `POST /offers/:id/accept` (idempotent) | `{ expectedVersionId }` | `Offer` with `transactionId`. Both items are reserved in the same database transaction. |
| `POST /offers/:id/decline`, `/withdraw` (idempotent) | none | `Offer` |
| `GET /me/items`, `POST /me/items` | `OfferItemInput` | `SwapItem[]` and 201 `SwapItem`. These are offer-only items: only the offer's recipient sees them. |
| `GET /transactions`, `GET /transactions/:id` | none | `Transaction[]` and `Transaction` (the agreement is frozen at acceptance) |
| `PUT /transactions/:id/meeting` | `{ place, time, note }` | `Transaction`. Private to the two people. |
| `POST /transactions/:id/meeting/agree` | none | `Transaction` |
| `POST /transactions/:id/confirm` | `{ checks: ConfirmCheck[] }` | `Transaction`. Completes when both people confirm. |
| `POST`, `DELETE /transactions/:id/cancellation`; `POST .../accept`, `.../decline` | `{ reason, note? }` | `Transaction` |
| `POST /transactions/:id/dispute` | `{ category, description, evidence: MediaRef[] }` | `Transaction` with `dispute.caseRef`. It also appears in `GET /me/reports`. |
| `POST /transactions/:id/review` | `{ rating: 1..5, note? }` | `Transaction`. Only after `COMPLETED`. |
| `GET /me/reviews` | none | `{ received, given }` as `ReviewWithContext[]` |

### Community

| Method and path | Request | Response |
| :--- | :--- | :--- |
| `GET /feed?cursor` | none | `Paginated<FeedPost>`. Each post's listing is joined live. Posts by people the viewer blocked are left out. |
| `GET /feed/:id`, `POST /feed` | `{ listingId, caption }` | `FeedPost`. 409 `ALREADY_SHARED`. |
| `GET /feed/:id/comments`, `POST /feed/:id/comments` | `{ body, parentId? }` | `FeedComment[]` newest first, and 201 `FeedComment`. Each comment carries `parentId`: null for a top-level comment, or the top-level comment it replies to. Threads are one level deep: a `parentId` naming a reply is stored against that reply's top-level comment. Returns 422 with a `parentId` field error when the parent isn't on this post or its thread was removed. A reply notifies the parent's author ("… replied to your comment") and the post's author. A comment hidden by a block takes its replies with it. A removed comment has an empty body and keeps its replies. Returns 429 `RATE_LIMITED`. |
| `GET /saved/ids`; `GET /saved/listings`, `/saved/posts`; `PUT`, `DELETE /saved/:kind/:id` | none | `SavedIds`, `ListingSummary[]` and `FeedPost[]`. Saving is idempotent. |
| `GET /conversations`, `POST /conversations` | `{ offerId }` or `{ transactionId }` | `Conversation[]`, and `{ id }`, which finds or creates the conversation |
| `GET /conversations/:id` | none | `ConversationDetail` with `blocked: none \| by-me \| by-them`, and offer cards built from the offer's versions |
| `POST /conversations/:id/messages` | `{ clientId, body }` | 201 `ChatMessage`. A repeated `clientId` is stored once. 403 `BLOCKED`. |
| `POST /conversations/:id/read` | none | 204 |
| `GET /notifications`, `GET /notifications/counts` | none | `AppNotification[]` and `{ notifications, messages }`. The client polls every 30 s. |
| `POST /notifications/:id/read`, `POST /notifications/read-all` | none | 204 |

### Trust and safety

| Method and path | Request | Response |
| :--- | :--- | :--- |
| `GET /reports/target/:type/:id` | `type`: `listing`, `post`, `comment`, `conversation`, `offer` or `user` | `ReportTarget { type, id, label, author }`. Returns 404 for removed or private targets. |
| `POST /reports` | `NewReport { targetType, targetId, reason, description, evidenceIds, alsoBlock? }` | 201 `{ report: CaseReport, duplicate: false }`, or 200 with `duplicate: true` and the open case. 422 when the reporter owns the target, or when `OTHER` comes with fewer than 10 characters. |
| `GET /me/reports` | none | `CaseReport[]`, newest first. Status only, never moderator notes (FE-TRU-03). Includes deal disputes. |
| `GET /me/blocks` | none | `BlockedPerson[]` |
| `PUT /me/blocks/:userId`, `DELETE /me/blocks/:userId` | none | 204. Idempotent. Blocking yourself returns 422. |

**What a block must enforce on the server (QA-18):**
- No new messages, offers, counters or accepts between the two people, in either direction.
- The blocker no longer sees the other person's posts and comments.
- Existing offers, deals and messages stay readable for both people.

### Listing review: the seller's side

Moderators approve or ask for changes in the admin console (`admin-frontend`, listing review design §6–7). This is what the seller's app needs back.

**`OwnListing.review`** (member's own listings only; never on `ListingDetail`, `ListingSummary` or any public read):

```ts
type ListingReviewOutcome = {
  outcome: 'approved' | 'changes_needed'
  reasonLabel: string | null  // the reason in plain words; null for an approval
  message: string | null      // the moderator's message to the seller, up to 500 characters
  decidedAt: string
}
// OwnListing gains: review: ListingReviewOutcome | null   (null if it never went through review)
```

- It is the **latest effective decision**. An overturned approval reads `changes_needed` with the overturn's reason and message. An overturned rejection reads `approved`.
- It **stays** when the seller edits or resubmits, until a new decision replaces it. So `PENDING_REVIEW` with `changes_needed` means "resubmitted"; the client says "Resubmitted. We're checking it again."
- It never carries who decided, an internal note or a reason code.
- The client reads `DRAFT` + `changes_needed` as **Changes needed**: a banner on My listings, the reason and message on the row and in the listing wizard, and "Resubmit for review" in place of "Publish listing".

**Notification kinds.** The server writes the title and body; the client maps the kind to an icon. Opening one shows the current state, as for other notifications.

| Kind | When | Title | Body | Link |
| :-- | :-- | :-- | :-- | :-- |
| `LISTING_APPROVED` | Approved | "Your listing is live" | "{title} is on Explore now." | `/me/listings?tab=active` |
| `LISTING_CHANGES_NEEDED` | Rejected | "{title} needs a few changes" | "{reasonLabel}." then " {message}" if any | `/listings/{id}/edit` |
| `LISTING_CHANGES_NEEDED` | Approval overturned | "{title} was taken down for changes" | as above | `/listings/{id}/edit` |
| `LISTING_RESTORED` | Rejection overturned | "{title} is live after all" | "We took a second look and approved it." | `/me/listings?tab=active` |

Approved alerts link to My listings rather than the public listing page, because the public page returns 404 once a listing is taken down.

**Offers when an approval is overturned.** Pending offers on the listing close as **`CLOSED_UNAVAILABLE`** with `closedReason: "The owner is making changes to this listing."` This replaces the admin design's `EXPIRED` (its §6.3): this app shows `EXPIRED` as "No one decided in time", which would be untrue here, while `CLOSED_UNAVAILABLE` already shows as "No longer available" with the server's reason.

### Promoted listings

Sellers can pay to promote a live listing. Promotion buys placement only: a **Promoted** label, a sponsored card in the Feed (labelled **Sponsored**), a row at the top of Explore and the `/promoted` page. It never changes the price, terms or review of a listing.

**Packages** come from config. An empty list switches promotion off, and the client then hides every way to buy it.

```ts
type PromotionPackage = { id: string; days: number; priceKobo: number }
// RuntimeConfig gains: promotionPackages: PromotionPackage[]
```

The mock's values are placeholders for the PM to set: `p3` 3 days ₦1,500, `p7` 7 days ₦3,000, `p14` 14 days ₦5,000.

**Public reads.** `ListingSummary` (and so `ListingDetail` and a feed post's listing) gains `promoted: boolean`. It is true only while a promotion is running **and** the listing is `ACTIVE`. Public reads carry nothing else about promotion: no price, package or time left.

**The owner's promotion.** `OwnListing` gains `promotion: OwnPromotion | null`, the latest one:

```ts
type PromotionStatus =
  | 'awaiting_payment' // checkout started, not paid
  | 'waiting'          // paid; the listing isn't live (under review, sent back, reserved)
  | 'running'          // paid and live: counting down
  | 'ended'            // all days used, or the listing was closed, completed or removed

type OwnPromotion = {
  id: string
  status: PromotionStatus
  days: number              // the package bought
  priceKobo: number
  remainingSeconds: number  // paid time not yet used; counts down only while running
  endsAt: string | null     // set only while running
}

// GET /promotions/:id
type PromotionReceipt = OwnPromotion & {
  listingId: string
  checkoutUrl: string | null // the provider's checkout while payment is open; null once paid or ended
}
```

| Method and path | Request | Response |
| :--- | :--- | :--- |
| `POST /listings/:id/promotion` (member, owner) | `{ packageId }` | 201 `{ promotionId, checkoutUrl }`. Allowed for the owner's `ACTIVE` or `PENDING_REVIEW` listing with no promotion `awaiting_payment`, `waiting` or `running`. 409 `INVALID_STATE` otherwise (drafts included), 422 with `field_errors.packageId` for an unknown package, 403 `ACCOUNT_RESTRICTED`, 403 `FORBIDDEN` for someone else's listing, 404 for a missing one. |
| `GET /promotions/:id` (member) | none | `PromotionReceipt`. Someone else's promotion returns 404, like any private record. |
| `GET /listings/promoted` | Explore's query: `q`, `category`, `area`, `mode`, `condition`, `price_min`, `price_max`, `cursor` | `Paginated<ListingSummary>`: listings with a running promotion only, most recently started first. |

**The checkout round trip.** The client never handles card details.
1. The wizard publishes the listing first, then calls `POST /listings/:id/promotion`. My listings calls it from the Promote sheet. Publishing never waits on payment: if this call fails, the listing stays published and the seller is told to promote it from My listings.
2. The client sends the seller to `checkoutUrl`. An absolute URL is a full page load; a same-site path goes through the router.
3. The provider returns the seller to **`/promotions/:promotionId/return`**. The page reads `GET /promotions/:id` every 2 seconds for up to 30 seconds while it is `awaiting_payment`, because the provider's webhook may land after the seller does. Then it shows one of: "Your listing is promoted" (`running`), "Payment received" (`waiting`), or "Payment not finished" (still `awaiting_payment`).
4. "Payment not finished" offers **Try again**, which reopens the same `checkoutUrl`. A second promotion can't be started while one is awaiting payment, so the backend must keep `checkoutUrl` usable (or reissue it) until the checkout lapses.
5. An unpaid checkout lapses after **1 hour**. It then disappears from `OwnListing.promotion`, and the listing is unaffected.

In the mock, `checkoutUrl` is `/mock-checkout/:id`, a "Sample payment page" that exists only with the mock API on. Its **Pay** calls `POST /mock-checkout/:id/pay`, which stands in for the provider's webhook. Neither the page nor the endpoint is part of the real contract.

**Clock rules.** Paid time counts down only while the listing is `ACTIVE`:
- Any other open state (under review, sent back for changes, reserved) moves the promotion to `waiting` and freezes `remainingSeconds`. Going live again resumes it with the time left.
- A promotion paid while its listing is under review starts when the listing is approved.
- `CLOSED`, `COMPLETED` or `REMOVED` ends it, and any unused days are lost (open question 20).
- Once a promotion has ended, the listing can be promoted again.

**Notification kinds.**

| Kind | When | Title | Body | Link |
| :-- | :-- | :-- | :-- | :-- |
| `PROMOTION_STARTED` | Paid and live: at once, or once approved | "{title} is now promoted" | "It shows as Promoted for {n} days." | `/me/listings?tab=active` |
| `PROMOTION_ENDED` | All paid days used | "Your promotion has ended" | "{title} is back to an ordinary listing. You can promote it again." | `/me/listings?tab=active` |

The mock sends nothing when a promotion ends because the listing was closed or sold. Open question 20 covers that case too.

**Placement.** The Feed reads the first page of `GET /listings/promoted` and puts one sponsored card after every fifth post, each listing once, never two in a row. Explore shows up to 10 matching promoted listings above its results and links to `/promoted` with the same query. If that endpoint fails, both simply leave promoted listings out.

## Open contract questions

1. **Publishing:** is publishing its own call (`POST /listings/:id/publish`, as mocked), or is it `PATCH` with `status`? Which moderation rules send a listing to `PENDING_REVIEW` instead of `ACTIVE`? A draft sent back for changes should always go back to `PENDING_REVIEW` when resubmitted.
2. **Signed uploads:** the client posts multipart to `/media`. If uploads go straight to object storage, the client needs a `POST /media/upload-url` → `{ uploadUrl, mediaId, headers }` step, plus a confirm call. Do uploads use an `Idempotency-Key`?
3. **Image variants and Save-Data (PRD §8):** the client shows one URL per photo. For smaller variants it needs either a `srcset` list per image or a sizing parameter on the CDN URL. With that in place, the client will send small variants when `navigator.connection.saveData` is on. It already skips hover prefetching then.
4. **Session cookie:** the cookie's name, `SameSite`, its domain (API and app on sibling subdomains?), its lifetime, and whether the session renews on activity. The client handles a 401 at any point by showing a sign-in sheet that keeps the draft.
5. **CSRF:** with cookie auth, does the API want a CSRF header or double-submit token on writes?
6. **Report queue:**
   - Confirm the statuses `RECEIVED`, `IN_REVIEW`, `ACTION_TAKEN` and `CLOSED`, and that they're the only ones a reporter sees.
   - Should a reporter be notified when the status changes? A `REPORT_UPDATED` notification kind would slot into the existing inbox.
7. **Case references:** reports, disputes and appeals share one `NX-######` sequence in the mock. Is that right?
8. **Appeals:** a decided appeal currently allows a new one. Is there a cool-down? Where is the decision shown? The appeal page shows it today, and a notification is proposed.
9. **Blocks and existing deals:** if a block happens during an open deal, may the deal still complete? The mock keeps deal actions working and stops only messages and new offers. Confirm this.
10. **Notification preferences (FE-NTF-02, P1):** not built. Essential alerts can't be turned off, and only marketing texts can be (`marketingOptIn`). Is a per-kind preferences endpoint wanted for the pilot?
11. **Profile photos:** `PATCH /me { avatarId }` takes an uploaded media id. Should profile photos be moderated before they show?
12. **Evidence shape:** reports send `evidenceIds: string[]`, and disputes send `evidence: MediaRef[]`. Which one should the API take? The client will align both to it.
13. **Runtime config:** the PRD lists support contacts in `/config`, and the mock has none. The safety pages point people to in-app reports until contacts exist.
14. **Listing review: resubmission limit.** Should resubmitting a listing sent back for changes have a limit, or a cooldown? The client has none today.
15. **Listing review: buyers on a takedown.** When an approval is overturned and offers close, are the buyers notified with a reason, or is the offer screen ("No longer available", with the reason) enough? Please also confirm `CLOSED_UNAVAILABLE` over `EXPIRED` for these offers.
16. **Listing review: email.** In-app only, or also email for "changes needed"? Sign-in moved to email, so the backend can send it.
17. **Listing review: what counts as "edited".** A rejection can only be overturned while the seller hasn't edited the draft. The wizard autosaves every change, so opening the draft and typing one character would block an overturn. Suggest that only a resubmission, or a change to a listing field the moderator judged, counts.
18. **Promotion: charging.** The PRD says ordinary listings are free. Does the PM confirm charging for promotion in the pilot, and the packages and prices? The mock's three are placeholders.
19. **Promotion: payment provider.** Which provider? What do `checkoutUrl`, the return URL and the webhook look like? The client only needs `checkoutUrl`, the return to `/promotions/:id/return`, and `GET /promotions/:id` to change once payment is confirmed. Can a checkout link be reopened until it lapses, so that "Try again" works?
20. **Promotion: closed or sold while promoted.** Unused days are lost today, and no notification is sent. Refund, credit, or nothing? And should the seller be told?
21. **Promotion: advertising rules.** Does the "Promoted" and "Sponsored" labelling meet ARCON guidance? Are there categories that can't be promoted?
22. **Promotion: receipts and VAT.** Is the provider's receipt enough, or does NextOwn issue its own?
23. **Promotion: fairness.** How do promoted listings rotate when there are many? The mock shows the most recently started first, and the Feed and Explore take only the first page.

## Accessibility checklist for VoiceOver and TalkBack

These still need someone to run them on real devices. The automated parts already pass: axe (0 violations on 27 routes at 390 px) and the keyboard tests in the suite.

- **Sign in:** the show/hide password button reads its state. On the code step, the code field reads as one field, "Confirm email" submits, and nothing submits on its own.
- **Explore:** filters open in a sheet that traps focus and returns it on close, and the results count is announced.
- **Listing:** the gallery is operable with swipe and with the next and previous buttons, and the photo position is read ("Photo 2 of 3"). Defects are read before Make an offer.
- **Offer composer:** each step's heading is announced, the error summary links to each field, and the "who pays whom" sentence is read in full.
- **Deal:** each confirmation checkbox reads its whole statement, and the dispute sheet's danger notice is read first.
- **Messages:** new messages from the other person are announced politely, and a blocked thread reads its notice instead of a composer.
- **Report, Block and Appeal:** the reason radio cards read their title and description, the block confirmation states its effect, and the case reference is announced on success.
- **Status badges:** every status is read as text, never as colour alone.
- **Listing review:** a "Changes needed" row reads its reason and the moderator's message (introduced as "Message from NextOwn"); the My listings banner is announced politely, and its link names where it goes.
- **Promoted listings:** sponsored cards read "Sponsored: {title}", and "Why am I seeing this?" reads its state (expanded or collapsed). The Promoted label is read as text on every card. The checkout return page announces "Checking your payment…", then the outcome.
