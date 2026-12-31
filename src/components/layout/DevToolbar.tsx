import { useQueryClient } from '@tanstack/react-query'
import { FlaskConical, X } from 'lucide-react'
import { useState } from 'react'
import { useMatch } from 'react-router'
import { meKey, useMe } from '@/features/account/api'
import { isAreaMocked } from '@/lib/features'
import { mockAuth, SAMPLE_CODE, SAMPLE_MEMBER_EMAIL, SAMPLE_MEMBER_ID, SAMPLE_PASSWORD } from '@/mocks/db/auth'
import { mockFeed } from '@/mocks/db/feed'
import { mockMessages } from '@/mocks/db/messages'
import { listingReview } from '@/mocks/db/listing-review'
import { listingsDb, mockListings } from '@/mocks/db/listings'
import { mockOffers } from '@/mocks/db/offers'
import { mockPromotions } from '@/mocks/db/promotions'
import { mockTransactions } from '@/mocks/db/transactions'
import { mockTrust } from '@/mocks/db/trust'
import { useDevSettings } from '@/mocks/dev-settings'
import { reviewReasons } from '@/mocks/fixtures/review-reasons'
import { needsChanges } from '@/lib/copy/status'
import type { OwnListing } from '@/types/api'

const tool = 'flex-1 rounded-control bg-white/10 px-2 py-2 font-medium hover:bg-white/20'

/**
 * Development and preview deployments: shows that the data is fictional and lets reviewers simulate slow
 * networks, a failed request, and account states through the mock API's real sign-in.
 */
export function DevToolbar() {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const { latencyMs, setLatency, failNext, setFailNext } = useDevSettings()
  const { data: me } = useMe()
  const [note, setNote] = useState<string | null>(null)
  const [liveListings, setLiveListings] = useState(() => listingsDb.goesLive())
  // On an offer's page, the offer controls act on that offer; elsewhere on the newest one that fits
  const offerId = useMatch('/offers/:id')?.params.id
  const dealId = useMatch('/transactions/:id')?.params.id
  const conversationId = useMatch('/messages/:id')?.params.id

  const refreshSession = () => queryClient.invalidateQueries({ queryKey: meKey })
  const act = (message: string, change: () => void) => {
    change()
    setNote(message)
    void refreshSession()
  }

  const listingsAct = (message: string, change: () => void) => {
    change()
    setNote(message)
    void queryClient.invalidateQueries({ queryKey: ['own-listings'] })
    void queryClient.invalidateQueries({ queryKey: ['listings'] })
  }

  // Listing review: the moderators' decisions, acting on the member's newest listing that fits
  const [reason, setReason] = useState('Photos missing or unclear')
  const [sellerMessage, setSellerMessage] = useState('')
  const newest = (fits: (l: OwnListing) => boolean) => (me ? listingsDb.ownedBy(me.id).find(fits)?.id : undefined)
  const reviewAct = (
    message: string,
    none: string,
    fits: (l: OwnListing) => boolean,
    decide: (id: string) => boolean,
  ) => {
    const id = newest(fits)
    setNote(id && decide(id) ? message : none)
    for (const key of ['own-listings', 'listings', 'notifications', 'offers']) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }
  const pending = (l: OwnListing) => l.status === 'PENDING_REVIEW'
  const nothingPending = 'Nothing of yours is under review. Publish a listing first.'
  const decision = () => ({ reasonLabel: reason, message: sellerMessage.trim() || null })

  // Promotions: the member's own, moved on as if time had passed
  const promotionsAct = (message: string, change: () => boolean) => {
    setNote(change() ? message : 'You have no promotion running.')
    for (const key of ['own-listings', 'listings', 'notifications', 'promotions']) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }

  const offersAct = (message: string, change: () => boolean) => {
    setNote(change() ? message : 'No open offer fits. Open one where the other person can act.')
    void queryClient.invalidateQueries({ queryKey: ['offers'] })
    void queryClient.invalidateQueries({ queryKey: ['my-items'] })
    void queryClient.invalidateQueries({ queryKey: ['own-listings'] })
    void queryClient.invalidateQueries({ queryKey: ['listings'] })
  }

  const dealAct = (message: string, change: () => boolean) => {
    setNote(change() ? message : 'No open deal fits. Open one that’s awaiting handover.')
    void queryClient.invalidateQueries({ queryKey: ['transactions'] })
    void queryClient.invalidateQueries({ queryKey: ['offers'] })
    void queryClient.invalidateQueries({ queryKey: ['own-listings'] })
    void queryClient.invalidateQueries({ queryKey: ['listings'] })
  }

  const communityAct = (message: string, change: () => boolean) => {
    setNote(change() ? message : 'Nothing fits. Open a conversation first.')
    void queryClient.invalidateQueries({ queryKey: ['conversations'] })
    void queryClient.invalidateQueries({ queryKey: ['notifications'] })
    void queryClient.invalidateQueries({ queryKey: ['feed'] })
    void queryClient.invalidateQueries({ queryKey: ['trust'] })
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-[calc(152px+env(safe-area-inset-bottom))] left-3 z-50 inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 text-caption font-semibold text-paper shadow-overlay desktop:bottom-4"
      >
        <FlaskConical aria-hidden className="size-3.5" />
        Sample data
      </button>
    )
  }

  return (
    <div
      role="region"
      aria-label="Developer tools"
      className="fixed bottom-[calc(152px+env(safe-area-inset-bottom))] left-3 z-50 max-h-[70dvh] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-card bg-ink p-4 text-compact text-paper shadow-overlay desktop:bottom-4"
    >
      <div className="mb-3 flex items-center justify-between">
        <p className="font-semibold">Mock API · fictional sample data</p>
        <button
          type="button"
          aria-label="Close developer tools"
          onClick={() => setOpen(false)}
          className="rounded p-1 hover:bg-white/10"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

      <label className="flex items-center justify-between gap-2 py-1">
        Network delay
        <select
          value={latencyMs}
          onChange={(e) => setLatency(Number(e.target.value))}
          className="rounded bg-white/10 px-2 py-1 text-paper"
        >
          <option value={0}>None</option>
          <option value={400}>Normal (0.4s)</option>
          <option value={1500}>Slow 3G (1.5s)</option>
          <option value={4000}>Very slow (4s)</option>
        </select>
      </label>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => setFailNext(true)} className={tool}>
          {failNext ? 'Next request fails' : 'Fail next request'}
        </button>
        <button type="button" onClick={() => void queryClient.invalidateQueries()} className={tool}>
          Refetch all
        </button>
      </div>

      {/* Mock sign-in controls only while sign-in itself is mocked; a live session lives on the server */}
      {isAreaMocked('auth') ? (
        <div className="mt-4 border-t border-white/15 pt-3">
          <p className="font-semibold">Account</p>
          <p className="mt-1 font-medium">{me ? `Signed in as ${me.displayName ?? 'a new member'}` : 'Signed out'}</p>
          <p className="mt-1 text-white/70">
            Sample member: <span className="font-semibold break-all text-paper">{SAMPLE_MEMBER_EMAIL}</span> with
            password <span className="font-semibold text-paper">{SAMPLE_PASSWORD}</span>. Emailed codes are always{' '}
            <span className="tabular font-semibold text-paper">{SAMPLE_CODE}</span>.
          </p>
          <div className="mt-2 flex gap-2">
            {me ? (
              <button type="button" onClick={() => act('Signed out.', () => mockAuth.expireSession())} className={tool}>
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => act('Signed in as the sample member.', () => mockAuth.signInAs(SAMPLE_MEMBER_ID))}
                className={tool}
              >
                Sign in as sample member
              </button>
            )}
            <button
              type="button"
              onClick={() => act('Next code request will be refused.', () => mockAuth.rateLimitNextRequest())}
              className={tool}
            >
              Rate-limit next code
            </button>
          </div>
          {me && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  // The server forgets the session but the app isn't told: the next member request finds out
                  mockAuth.expireSession()
                  setNote('Session expired. Save something to see the prompt.')
                }}
                className={tool}
              >
                Expire session
              </button>
              <button
                type="button"
                onClick={() =>
                  act(me.restricted ? 'Restriction lifted.' : 'Account restricted.', () =>
                    mockAuth.setRestricted(!me.restricted),
                  )
                }
                className={tool}
              >
                {me.restricted ? 'Lift restriction' : 'Restrict account'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 border-t border-white/15 pt-3">
          <p className="font-semibold">Account</p>
          <p className="mt-1 font-medium">{me ? `Signed in as ${me.displayName ?? 'a new member'}` : 'Signed out'}</p>
          <p className="mt-1 text-white/70">Sign-in uses the real API. Codes arrive by email.</p>
        </div>
      )}

      {me && (
        <div className="mt-4 border-t border-white/15 pt-3">
          <p className="font-semibold">Listings</p>
          <label className="mt-2 flex items-center justify-between gap-2">
            New listings go live straight away
            <input
              type="checkbox"
              checked={liveListings}
              onChange={(e) => {
                mockListings.publishLive(e.target.checked)
                setLiveListings(e.target.checked)
              }}
              className="size-4 accent-[var(--nx-teal)]"
            />
          </label>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() =>
                listingsAct('Listings under review approved.', () => {
                  listingReview.approveAllPending()
                  void queryClient.invalidateQueries({ queryKey: ['notifications'] })
                })
              }
              className={tool}
            >
              Approve reviews
            </button>
            <button
              type="button"
              onClick={() =>
                listingsAct('Your first active listing has expired.', () => {
                  const active = listingsDb.ownedBy(me.id).find((l) => l.status === 'ACTIVE')
                  if (active) mockListings.expire(active.id)
                })
              }
              className={tool}
            >
              Expire a listing
            </button>
          </div>

          <p className="mt-3 font-medium">Review your newest listing under review</p>
          <label className="mt-2 flex flex-col gap-1">
            Reason
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="rounded-control bg-white/10 px-2 py-1.5"
            >
              {reviewReasons.map((label) => (
                <option key={label} value={label} className="text-ink">
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="mt-2 flex flex-col gap-1">
            Message to seller
            <textarea
              value={sellerMessage}
              maxLength={500}
              rows={2}
              onChange={(e) => setSellerMessage(e.target.value)}
              className="rounded-control bg-white/10 px-2 py-1.5"
            />
          </label>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() =>
                reviewAct('Approved. The seller was told it’s live.', nothingPending, pending, (id) =>
                  listingReview.approve(id),
                )
              }
              className={tool}
            >
              Approve
            </button>
            <button
              type="button"
              onClick={() =>
                reviewAct('Sent back for changes.', nothingPending, pending, (id) =>
                  listingReview.askForChanges(id, decision()),
                )
              }
              className={tool}
            >
              Ask for changes
            </button>
          </div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() =>
                reviewAct(
                  'Taken down for changes. Its open offers ended.',
                  'Nothing of yours is live.',
                  (l) => l.status === 'ACTIVE',
                  (id) => listingReview.takeDown(id, decision()),
                )
              }
              className={tool}
            >
              Take down a live listing
            </button>
            <button
              type="button"
              onClick={() =>
                reviewAct('Approved after a second look.', 'Nothing of yours needs changes.', needsChanges, (id) =>
                  listingReview.restore(id),
                )
              }
              className={tool}
            >
              Approve after a second look
            </button>
          </div>
        </div>
      )}
      {me && (
        <div className="mt-4 border-t border-white/15 pt-3">
          <p className="font-semibold">Promotions</p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => promotionsAct('Your newest promotion has ended.', () => mockPromotions.endNewest(me.id))}
              className={tool}
            >
              End my newest promotion
            </button>
            <button
              type="button"
              onClick={() =>
                promotionsAct('A day has passed for every promotion.', () => {
                  if (!mockPromotions.hasRunning(me.id)) return false
                  mockPromotions.advance(86_400_000)
                  return true
                })
              }
              className={tool}
            >
              Move promotion clocks forward a day
            </button>
          </div>
        </div>
      )}
      {/* These act on the mock's offers; live offers change only on staging */}
      {me && isAreaMocked('offers') && (
        <div className="mt-4 border-t border-white/15 pt-3">
          <p className="font-semibold">Offers {offerId ? '· this offer' : '· newest open offer'}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => offersAct('The other person countered.', () => mockOffers.otherPartyCounters(offerId))}
              className={tool}
            >
              They counter
            </button>
            <button
              type="button"
              onClick={() => offersAct('The other person accepted.', () => mockOffers.otherPartyAccepts(offerId))}
              className={tool}
            >
              They accept
            </button>
            <button
              type="button"
              onClick={() =>
                offersAct('The owner accepted someone else’s offer.', () => mockOffers.closeByOtherAcceptance(offerId))
              }
              className={tool}
            >
              Owner picks another
            </button>
            <button
              type="button"
              onClick={() => offersAct('The offer expired.', () => mockOffers.expire(offerId))}
              className={tool}
            >
              Expire offer
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              mockOffers.saveThenFailNext()
              setNote('The next offer action saves, then its answer is lost.')
            }}
            className={`${tool} mt-2 w-full`}
          >
            Next offer action: save, then lose the answer
          </button>
        </div>
      )}
      {/* These act on the mock's deals; live deals change only on staging */}
      {me && isAreaMocked('transactions') && (
        <div className="mt-4 border-t border-white/15 pt-3">
          <p className="font-semibold">Exchange {dealId ? '· this deal' : '· newest open deal'}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                dealAct('They suggested a meeting.', () => mockTransactions.otherPartyProposesMeeting(dealId))
              }
              className={tool}
            >
              They suggest a meeting
            </button>
            <button
              type="button"
              onClick={() => dealAct('They confirmed their side.', () => mockTransactions.otherPartyConfirms(dealId))}
              className={tool}
            >
              They confirm
            </button>
            <button
              type="button"
              onClick={() => dealAct('They reported a problem.', () => mockTransactions.otherPartyDisputes(dealId))}
              className={tool}
            >
              They report a problem
            </button>
            <button
              type="button"
              onClick={() => dealAct('The reservation has 20 hours left.', () => mockTransactions.nearlyEnd(dealId))}
              className={tool}
            >
              Reservation nearly over
            </button>
            <button
              type="button"
              onClick={() => dealAct('The reservation ended.', () => mockTransactions.endReservation(dealId))}
              className={tool}
            >
              End reservation
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              mockTransactions.saveThenFailNext()
              setNote('The next deal action saves, then its answer is lost.')
            }}
            className={`${tool} mt-2 w-full`}
          >
            Next deal action: save, then lose the answer
          </button>
        </div>
      )}
      {me && (
        <div className="mt-4 border-t border-white/15 pt-3">
          <p className="font-semibold">Community {conversationId ? '· this conversation' : '· newest conversation'}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {/* These act on the mock's conversations; live conversations change only on staging */}
            {isAreaMocked('messages') && (
              <>
                <button
                  type="button"
                  onClick={() => communityAct('They replied.', () => mockMessages.otherPartyReplies(conversationId))}
                  className={tool}
                >
                  They reply
                </button>
                <button
                  type="button"
                  onClick={() =>
                    communityAct('Their last message was removed.', () =>
                      mockMessages.moderateLastFromOther(conversationId),
                    )
                  }
                  className={tool}
                >
                  Moderate their message
                </button>
                <button
                  type="button"
                  onClick={() =>
                    communityAct('Block switched.', () => mockMessages.toggleBlockedByOther(conversationId))
                  }
                  className={tool}
                >
                  They block / unblock you
                </button>
              </>
            )}
            {isAreaMocked('feed') && (
              <button
                type="button"
                onClick={() => communityAct('A comment was removed.', () => mockFeed.removeNewestComment())}
                className={tool}
              >
                Remove a comment
              </button>
            )}
          </div>
          {isAreaMocked('feed') && (
            <button
              type="button"
              onClick={() => {
                mockFeed.rateLimitNextComment()
                setNote('Your next comment will be refused as too fast.')
              }}
              className={`${tool} mt-2 w-full`}
            >
              Rate-limit next comment
            </button>
          )}
          {isAreaMocked('myReports') && (
            <button
              type="button"
              onClick={() => communityAct('Your newest report moved on.', () => mockTrust.advanceNewestReport(me.id))}
              className={`${tool} mt-2 w-full`}
            >
              Move my newest report forward
            </button>
          )}
        </div>
      )}
      <p role="status" className="mt-2 text-caption text-white/70 empty:hidden">
        {note}
      </p>
    </div>
  )
}
