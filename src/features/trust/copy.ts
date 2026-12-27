import { CircleCheck, CircleSlash, Eye, Inbox } from 'lucide-react'
import type { StatusDisplay } from '@/lib/copy/status'
import type { DisputeCategory, ReportReasonCode, ReportStatus, ReportTargetType } from '@/types/api'

/**
 * Report reasons in the reporter's words (ruling R7-2), keyed by the server's codes. The hints say what each
 * covers, not what will happen. `for` limits a reason to the targets it fits; without it, it fits everything.
 */
const reasonCopy: Record<string, { title: string; description: string; for?: ReportTargetType[] }> = {
  SCAM_OR_FRAUD: {
    title: 'Scam or fraud',
    description: 'Asking for payment first, fake proof of payment, a bait item',
  },
  MISLEADING_LISTING: {
    title: 'Misleading or fake item',
    description: 'Photos or details that aren’t the real item',
    for: ['listing', 'post', 'offer'],
  },
  PROHIBITED_ITEM: { title: 'Prohibited item', description: 'Something the community rules don’t allow' },
  FAKE_PROFILE: {
    title: 'Fake profile',
    description: 'Pretending to be someone else, or not a real person',
    for: ['user'],
  },
  HARASSMENT: { title: 'Harassment or hate', description: 'Insults, pressure or abuse aimed at a person' },
  UNSAFE_BEHAVIOR: { title: 'Threat or safety risk', description: 'Threats, or a meeting that felt unsafe' },
  NO_SHOW: {
    title: 'They didn’t show up',
    description: 'Agreed to meet, then didn’t come',
    for: ['user', 'offer', 'transaction', 'conversation'],
  },
  PAYMENT_ISSUE: {
    title: 'Payment problem',
    description: 'Paid less, paid late, or a payment that didn’t arrive',
    for: ['user', 'offer', 'transaction', 'conversation'],
  },
  SPAM: { title: 'Spam', description: 'Repeated posts, ads or links' },
  OTHER: { title: 'Something else', description: 'Tell us in your own words' },
}

/** "fake profile" → "Fake profile", for a code the app has no words for yet. */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()

/** The server's reasons that fit this target, in the app's words, with "Something else" last. */
export function reasonOptions(
  codes: ReportReasonCode[],
  target: ReportTargetType,
): { value: string; title: string; description?: string }[] {
  const known = Object.keys(reasonCopy)
  const fitting = codes.filter(({ code }) => {
    const only = reasonCopy[code]?.for
    return !only || only.includes(target)
  })
  // The app's order for codes it knows, then any new ones, with OTHER always last
  const rank = (code: string) =>
    code === 'OTHER' ? Infinity : known.includes(code) ? known.indexOf(code) : known.length
  return [...fitting]
    .sort((a, b) => rank(a.code) - rank(b.code))
    .map(({ code, label }) => {
      const words = reasonCopy[code]
      return words
        ? { value: code, title: words.title, description: words.description }
        : { value: code, title: sentence(label) }
    })
}

const disputeReasons: Record<DisputeCategory, string> = {
  CONDITION: 'Item not as described',
  NO_SHOW: 'They didn’t show up',
  PAYMENT: 'Payment disagreement',
  UNSAFE: 'Felt unsafe',
  OTHER: 'Something else',
}

/** A case's reason in words: a report reason, or a deal problem's category. */
export function reasonLabel(reason: string): string {
  return reasonCopy[reason]?.title ?? disputeReasons[reason as DisputeCategory] ?? sentence(reason.replaceAll('_', ' '))
}

export const targetNoun: Record<ReportTargetType, string> = {
  listing: 'listing',
  post: 'post',
  comment: 'comment',
  conversation: 'conversation',
  offer: 'offer',
  user: 'profile',
  transaction: 'deal',
}

/** FE-TRU-03: what a case's status means, without moderator notes. */
export const reportStatuses: Record<ReportStatus, StatusDisplay & { meaning: string }> = {
  RECEIVED: { label: 'Received', tone: 'info', icon: Inbox, meaning: 'Waiting for the safety team.' },
  IN_REVIEW: { label: 'In review', tone: 'warning', icon: Eye, meaning: 'Someone is looking into it.' },
  ACTION_TAKEN: {
    label: 'Action taken',
    tone: 'success',
    icon: CircleCheck,
    meaning: 'We acted on what you reported.',
  },
  CLOSED: { label: 'Closed', tone: 'neutral', icon: CircleSlash, meaning: 'Reviewed. No further action.' },
}

/** FE-TRU-01 confirmation, verbatim. */
export const reportReceived = (caseRef: string) => `We received report ${caseRef}.`

/** Ends a sentence on a name without doubling an initial's full stop: "You blocked Chidi O." */
export const endsWith = (name: string) => (name.endsWith('.') ? name : `${name}.`)

export const blockEffect = (name: string) =>
  `You and ${name} won’t be able to message each other or make new offers to each other, and you won’t see their posts or comments. They aren’t told. Your existing offers, deals and messages stay readable.`
