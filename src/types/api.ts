/** API resource shapes (PRD §6, NX-PRD-001 §6). Money is integer kobo; times are ISO UTC strings. */

export type ListingStatus =
  'DRAFT' | 'PENDING_REVIEW' | 'ACTIVE' | 'RESERVED' | 'EXPIRED' | 'COMPLETED' | 'CLOSED' | 'REMOVED'

export type TradeMode = 'CASH' | 'SWAP'

export type ItemCondition = 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'FOR_PARTS'

export type CashDirection = 'OFFERER_PAYS_OWNER' | 'OWNER_PAYS_OFFERER' | 'NONE'

export type City = { id: string; name: string }

export type Area = { id: string; name: string; cityId: string }

export type CategoryField = {
  id: string
  label: string
  type: 'text' | 'select' | 'percent'
  options?: string[]
  allowUnknown?: boolean
}

export type Category = { id: string; name: string; fields: CategoryField[] }

export type ListingImage = { url: string; alt: string; width: number; height: number }

export type PublicSeller = {
  id: string
  displayName: string
  avatarUrl?: string
  emailConfirmed: boolean
  reviewCount: number
  rating?: number
  areaName: string
}

export type OwnershipDeclaration = 'OWNS_ITEM' | 'AUTHORISED_TO_SELL'

export type ListingSummary = {
  id: string
  slug: string
  title: string
  categoryId: string
  condition: ItemCondition
  /** One-line defect summary shown on cards; full disclosure lives on the detail. */
  defectSummary?: string
  acceptedModes: TradeMode[]
  /** Null when the listing is swap-only. */
  askingKobo: number | null
  areaName: string
  status: ListingStatus
  urgencyEndsAt?: string
  publishedAt: string
  cover: ListingImage
  /** True for fictional mock data. */
  sample?: boolean
  /** A paid promotion is running on it (it's live and labelled Promoted). */
  promoted: boolean
  /** The seller lists it for its owner (OpenAPI document, 2026-12-28). */
  listedOnBehalfOfOwner?: boolean
}

/** Full public listing (PRD FE-LDT-01). Removed listings come back stripped: no photos, text or seller. */
export type ListingDetail = ListingSummary & {
  images: ListingImage[]
  description: string
  /** Disclosed defects, one per line; shown above the offer CTA. */
  defects: string[]
  repairs?: string
  accessories?: string
  /** What the owner would like in a swap. */
  desiredSwap?: string
  categoryFields: { label: string; value: string }[]
  seller: PublicSeller
}

/** A person's public profile (PRD FE-PRF-01): never a phone number or an exact location. */
export type PublicProfile = PublicSeller & { memberSince: string }

/** The signed-in member (`GET /me`). Only the last four digits of their own phone come back. */
export type Me = {
  id: string
  /** Null until onboarding sets it. */
  displayName: string | null
  areaId: string | null
  interests: string[]
  /** The sign-in email, confirmed with a code at sign-up. Never shown to other people. Null for legacy accounts. */
  email: string | null
  /** The server still sends it for older accounts; the app no longer collects or shows a phone. */
  phoneLast4: string | null
  onboarded: boolean
  restricted: boolean
  restriction?: { reason: string }
  marketingOptIn: boolean
  reviewCount: number
  rating?: number
  memberSince: string
  deletionRequestedAt: string | null
  /** The terms version `PATCH /me` `acceptTerms` must name. */
  termsVersion?: string
  avatarUrl?: string
}

export type Appeal = { caseRef: string; status: 'RECEIVED' | 'IN_REVIEW' | 'DECIDED'; createdAt: string }

/** `PATCH /me`. `acceptTerms` records the terms and 18+ acknowledgment that completes onboarding (ACC-04). */
export type MeUpdate = Partial<Pick<Me, 'displayName' | 'areaId' | 'interests' | 'marketingOptIn'>> & {
  acceptTerms?: { version: string; adult: boolean }
  /** An uploaded photo's media id, or null to remove the profile photo. */
  avatarId?: string | null
}

/** An uploaded photo: the image plus the media id the listing refers to. */
export type MediaRef = ListingImage & { id: string }

/**
 * What the owner edits in the listing wizard (PRD LST-02/03/04). Drafts may be incomplete; publishing
 * validates it. `defects` is one disclosed defect per entry; `noDefects` is the explicit "none" answer.
 */
export type ListingInput = {
  title: string
  categoryId: string | null
  /** Category field id → value; `"unknown"` records "Not known". */
  categoryFields: Record<string, string>
  description: string
  /** In display order; the first is the cover. */
  photos: MediaRef[]
  condition: ItemCondition | null
  defects: string[]
  noDefects: boolean
  repairs: string
  accessories: string
  ownershipConfirmed: boolean
  /** Owns it, or sells it for the owner (shown to buyers as "Listed on behalf of the owner"). Null until answered. */
  ownershipDeclaration: OwnershipDeclaration | null
  modes: TradeMode[]
  askingKobo: number | null
  desiredSwap: string
  openToOffers: boolean
  areaId: string | null
  quickSell: boolean
  quickSellHours: number | null
}

/** One of the member's own listings, in any state (`GET /me/listings`). */
/**
 * The latest review decision on one of the member's own listings, in the server's plain words. It never
 * carries who decided, internal notes or reason codes. It stays until a new decision replaces it, so a
 * listing under review with `changes_needed` is a resubmission.
 */
export type ListingReviewOutcome = {
  outcome: 'approved' | 'changes_needed'
  /** The reason in plain words ("Photos missing or unclear"); null for an approval. */
  reasonLabel: string | null
  /** The moderator's message to the seller, up to 500 characters; null when none. */
  message: string | null
  decidedAt: string
}

export type OwnListing = ListingInput & {
  id: string
  slug: string
  status: ListingStatus
  updatedAt: string
  publishedAt?: string
  urgencyEndsAt?: string
  /** Null when the listing never went through review. Only the owner gets this. */
  review: ListingReviewOutcome | null
  /** The latest paid promotion, or null. Only the owner gets this. */
  promotion: OwnPromotion | null
}

/** A way to promote a listing, priced by the server (kobo). */
export type PromotionPackage = { id: string; days: number; priceKobo: number }

/**
 * `awaiting_payment`: checkout started, not paid. `waiting`: paid, but the listing isn't live, so the clock is
 * paused. `running`: paid and live, counting down. `ended`: all days used, or the listing closed or sold.
 */
export type PromotionStatus = 'awaiting_payment' | 'waiting' | 'running' | 'ended'

export type OwnPromotion = {
  id: string
  status: PromotionStatus
  /** The package bought. */
  days: number
  priceKobo: number
  /** Paid time not yet used; counts down only while running. */
  remainingSeconds: number
  /** Set only while running. */
  endsAt: string | null
}

/** `GET /promotions/:id`, owner only: read on return from checkout. */
export type PromotionReceipt = OwnPromotion & {
  listingId: string
  /** The provider's checkout, while payment is still open; null once paid or ended. */
  checkoutUrl: string | null
}

export type ListingSuggestion =
  { kind: 'query'; label: string } | { kind: 'category'; label: string; categoryId: string }

export type Paginated<T> = { items: T[]; nextCursor: string | null; total?: number }

export type RuntimeConfig = {
  /** The cities with active areas, in the server's display order (`GET /cities`). */
  cities: City[]
  areas: Area[]
  categories: Category[]
  offerLifetimeHours: number
  quickSellOptionsHours: number[]
  reservationDays: number
  photoLimits: { min: number; max: number }
  /** Ways to promote a listing; empty when promotion is switched off. */
  promotionPackages: PromotionPackage[]
  /** How to reach support (PRD §3.2: from config, never hard-coded). Each part is optional; unset ones aren't shown. */
  support?: SupportContacts
  /** Official social channels, in the order to show them. */
  social?: SocialChannel[]
  /** The terms version onboarding accepts (`GET /config`); `Me.termsVersion` wins when both are known. */
  termsVersion?: string
}

export type SupportContacts = {
  email?: string
  /** Display form, e.g. "+234 803 123 4567". */
  phone?: string
  /** International digits for a wa.me link, e.g. "2348031234567". */
  whatsapp?: string
  /** When a person answers, e.g. "Mon to Sat, 9am to 6pm WAT". */
  hours?: string
}

export type SocialChannel = { network: 'instagram' | 'x' | 'tiktok' | 'facebook'; handle: string; url: string }

/** How an offer is made up (PRD §7.1). Listings accept CASH and/or SWAP; Swap + cash balances a swap. */
export type OfferMode = 'CASH' | 'SWAP' | 'SWAP_PLUS_CASH'

export type OfferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN' | 'EXPIRED' | 'CLOSED_UNAVAILABLE'

/**
 * Something the offerer can put into a swap: one of their own listings, or an offer-only item that only the
 * person they offer it to can see (LST-07).
 */
export type SwapItem = {
  id: string
  title: string
  condition: ItemCondition
  defects: string[]
  repairs?: string
  photos: MediaRef[]
  source: 'listing' | 'offer-only'
  /** Public listing page, for items that are listed. */
  listingSlug?: string
  /** False once the item is reserved for another deal, or no longer listed. */
  available: boolean
  unavailableReason?: string
}

/** What a person creates in "Add an item" while making a swap offer. */
export type OfferItemInput = {
  title: string
  condition: ItemCondition | null
  defects: string[]
  noDefects: boolean
  repairs: string
  photos: MediaRef[]
  ownershipConfirmed: boolean
}

/** The terms of one offer version, as sent to the API (PRD §7.1 payload table). */
export type OfferTerms = {
  mode: OfferMode
  offeredItemId: string | null
  cashKobo: number
  cashDirection: CashDirection
  note: string
}

/** One immutable version of an offer: the first offer or a counter. */
export type OfferVersion = OfferTerms & {
  id: string
  number: number
  authorId: string
  offeredItem: SwapItem | null
  createdAt: string
}

/** A negotiation between the person offering and the listing's owner, as seen by one of them. */
export type Offer = {
  id: string
  /** The listing as it is now (live status and price), not as it was when the offer was made. */
  listing: ListingSummary
  offerer: PublicSeller
  owner: PublicSeller
  viewerRole: 'offerer' | 'owner'
  status: OfferStatus
  /** Oldest first; the last one is current. */
  versions: OfferVersion[]
  /** Whose decision is next; null once the offer is closed. */
  turnUserId: string | null
  expiresAt: string
  createdAt: string
  updatedAt: string
  /** Why it closed, in words, e.g. "The owner accepted another offer." */
  closedReason?: string
  /** Set once accepted. */
  transactionId?: string
  /** Where the deal stands once accepted. */
  transactionStatus?: TransactionStatus
  /** Changed since the viewer last opened it. */
  unread: boolean
}

export type NewOffer = OfferTerms & { listingId: string }

export type TransactionStatus = 'AWAITING_HANDOVER' | 'COMPLETED' | 'DISPUTED' | 'CANCELLED' | 'EXPIRED'

/** One item exactly as it was agreed: copied at acceptance, never read from the live listing (QA-08). */
export type SnapshotItem = {
  title: string
  condition: ItemCondition
  defects: string[]
  repairs?: string
  photos: ListingImage[]
  listingSlug?: string
}

/** The frozen terms of an accepted offer (FE-TRX-01). */
export type AgreementSnapshot = {
  mode: OfferMode
  listingItem: SnapshotItem
  offeredItem: SnapshotItem | null
  cashKobo: number
  cashDirection: CashDirection
  versionNumber: number
  acceptedAt: string
}

/** Private to the two people (FE-TRX-03). `agreedBy` holds who has said yes to this exact proposal. */
export type Meeting = { place: string; time: string; note: string; proposedBy: string; agreedBy: string[] }

/** The statements a person ticks when confirming their side (FE-TRX-05). */
export type ConfirmCheck = 'received' | 'gave' | 'cash'

export type CancelReason = 'CHANGED_MIND' | 'CANT_MEET' | 'ITEM_PROBLEM' | 'OTHER'

export type DisputeCategory = 'CONDITION' | 'NO_SHOW' | 'PAYMENT' | 'UNSAFE' | 'OTHER'

export type Review = {
  rating: number
  note?: string
  authorId: string
  subjectId: string
  createdAt: string
}

export type DealPerson = Pick<PublicSeller, 'id' | 'displayName'>

export type Transaction = {
  id: string
  offerId: string
  /** `UNKNOWN` when the server sends a status the app doesn't know yet: shown as "updating", with no actions. */
  status: TransactionStatus | 'UNKNOWN'
  /** Sent back as `expectedVersion` on every change, so a stale screen can't overwrite a newer state. */
  version: number
  viewerRole: 'offerer' | 'owner'
  /** The server sends only these two facts about each person on a deal. */
  offerer: DealPerson
  owner: DealPerson
  agreement: AgreementSnapshot
  meeting: Meeting | null
  /** When each person confirmed their side, or null. */
  confirmations: { offerer: string | null; owner: string | null }
  reservationExpiresAt: string
  /** `caseRef` once support opens a case. */
  dispute?: { caseRef?: string; openedBy: string; category: DisputeCategory }
  /** Why it ended, in words, for cancelled and expired deals. */
  endedReason?: string
  completedAt?: string
  endedAt?: string
  /** Reviews unlock only on COMPLETED; `mine` once the reader has left one. */
  review: { eligible: boolean; mine?: Review; theirs?: Review }
  createdAt: string
  updatedAt: string
}

/** A review in My reviews. The names and item come from the deal, so they're missing when the deal isn't listed. */
export type ReviewWithContext = Review & {
  authorName?: string
  subjectName?: string
  itemTitle?: string
  transactionId: string
}

/** A feed highlight (FE-FED-01): a caption on one of the author's listings. Price and status are the listing's own. */
/** Who wrote a post or comment (`FeedAuthorDto`): no review count, and a photo only if the server adds one. */
export type FeedAuthor = {
  id: string
  displayName: string
  emailConfirmed: boolean
  areaName: string | null
  avatarUrl?: string
}

export type FeedPost = {
  id: string
  author: FeedAuthor
  caption: string
  /** The listing as it is now; null once the listing or the post was removed. */
  listing: ListingSummary | null
  commentCount: number
  createdAt: string
  /** Set when moderators removed the post or its listing (ruling R6-2). */
  removed?: boolean
}

export type FeedComment = {
  id: string
  author: FeedAuthor
  /** Empty when moderators removed it. */
  body: string
  removed: boolean
  createdAt: string
  /** The top-level comment this one replies to; null for a top-level comment. Threads are one level deep. */
  parentId: string | null
}

/** What the member has saved, for toggles (FE-SAV-01). */
export type SavedIds = { listings: string[]; posts: string[] }

export type SavedKind = 'listing' | 'post'

/** An offer version as it appears in chat: the terms in words come from these, never from message text (R6-6). */
export type OfferCardData = {
  offerId: string
  versionNumber: number
  authorId: string
  terms: OfferTerms
  listingTitle: string
  itemTitle: string | null
  /** The offer's status now, and whether this is still the version on the table. */
  offerStatus: OfferStatus
  current: boolean
}

export type ChatMessage = {
  id: string
  /** Chosen by the sender; a retry with the same one is stored once (FE-MSG-02). */
  clientId: string
  senderId: string
  kind: 'text' | 'offer' | 'event'
  /** Plain text. Empty when moderated. */
  body: string
  moderated?: boolean
  offer?: OfferCardData
  /** For events: where the line links, e.g. the deal. */
  link?: string
  createdAt: string
}

export type ConversationBlock = 'none' | 'by-me' | 'by-them'

/** A chat between two people about one listing, tied to an offer and, once accepted, a deal (ruling R6-5). */
export type Conversation = {
  id: string
  listing: ListingSummary
  other: PublicSeller
  /** The reader's side in the offer, so offer cards read from their side. */
  viewerRole: 'offerer' | 'owner'
  offerId: string
  offerStatus: OfferStatus
  transactionId?: string
  transactionStatus?: TransactionStatus
  blocked: ConversationBlock
  lastMessage?: { body: string; senderId: string; createdAt: string; kind: ChatMessage['kind'] }
  unreadCount: number
  updatedAt: string
}

export type ConversationDetail = Conversation & { messages: ChatMessage[] }

export type NotificationKind =
  | 'OFFER_RECEIVED'
  | 'OFFER_COUNTERED'
  | 'OFFER_ACCEPTED'
  | 'OFFER_DECLINED'
  | 'OFFER_WITHDRAWN'
  | 'MEETING_UPDATED'
  | 'CONFIRMED'
  | 'CANCEL_REQUESTED'
  | 'DISPUTE_OPENED'
  | 'MESSAGE'
  | 'COMMENT'
  | 'LISTING_APPROVED'
  | 'LISTING_CHANGES_NEEDED'
  | 'LISTING_RESTORED'
  | 'PROMOTION_STARTED'
  | 'PROMOTION_ENDED'

/** An in-app alert (FE-NTF-01). The text says what happened then; `link` opens where things stand now. */
/** What a notification is about, as the server groups them. */
export type NotificationType = 'OFFER' | 'MESSAGE' | 'TRANSACTION' | 'LISTING' | 'SYSTEM'

/** Whether one kind of update shows in the app and is emailed (`/notifications/preferences`). */
export type NotificationPreference = { type: NotificationType; inApp: boolean; email: boolean }

export type AppNotification = {
  id: string
  kind: NotificationType
  title: string
  body?: string
  link: string
  read: boolean
  createdAt: string
}

export type NotificationCounts = { notifications: number; messages: number }

/** What can be reported from `/report/:type/:id` (FE-TRU-01). Deals are reported from the deal (ruling R7-1). */
export type ReportTargetType = 'listing' | 'post' | 'comment' | 'conversation' | 'offer' | 'user' | 'transaction'

/** A reason code from `GET /reports/reason-codes`, e.g. `SCAM_OR_FRAUD`. The server owns the list. */
export type ReportReason = string

/** One entry of `GET /reports/reason-codes`. */
export type ReportReasonCode = { code: string; label: string }

export type ReportStatus = 'RECEIVED' | 'IN_REVIEW' | 'ACTION_TAKEN' | 'CLOSED'

/** What a report is about, as the reporter may see it. `author` is who would be blocked alongside the report. */
/** What `POST /reports` takes as `targetType`: posts are `feed`, and comments and conversations aren't targets. */
export type ServerReportTargetType = 'user' | 'listing' | 'offer' | 'transaction' | 'feed'

/** How a report reaches the server when the app's target isn't one of its own: a comment goes as its post. */
/** How the server takes the report: posts as `feed`, and a comment as its post plus the comment's ID. */
export type ReportSendAs = { targetType: ServerReportTargetType; targetId: string; commentId?: string }

export type ReportTarget = {
  type: ReportTargetType
  id: string
  label: string
  author: { id: string; displayName: string } | null
  sendAs?: ReportSendAs
}

export type NewReport = {
  targetType: ReportTargetType
  targetId: string
  reasonCode: ReportReason
  description: string
  /** Block this person too, with its own request once the report is in (`PUT /me/blocks/:id`). */
  blockUserId?: string
  sendAs?: ReportSendAs
}

/** One of the member's own cases (FE-TRU-03): status only, never moderator notes. */
export type CaseReport = {
  id: string
  caseRef: string
  targetType: ReportTargetType
  /** What was reported, by name. The server sends only its kind, so this is the mock's extra. */
  targetLabel?: string
  /** A report reason code, or a deal problem's category (`DisputeCategory`). */
  reason: string
  status: ReportStatus
  createdAt: string
  updatedAt?: string
}

/**
 * `POST /reports` (roadmap fact 13). `caseRef` is the case ID, or the report ID while no case is open yet;
 * `duplicate` when the same target was already reported (a 201, not a 409).
 */
export type ReportReceipt = { reportId: string; caseRef: string; duplicate: boolean }

export type BlockedPerson = { id: string; displayName: string; avatarUrl?: string; blockedAt: string }
