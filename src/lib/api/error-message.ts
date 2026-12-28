import { toApiError, type ApiErrorCode } from '@/lib/api/api-error'

// The yes/no checks live apart so first-load code (session, query retries) doesn't carry the wording
export {
  isConflict,
  isMissingOrPrivate,
  isNotFound,
  isRefused,
  isRetryable,
  isSignedOut,
  isStaleCursor,
} from '@/lib/api/error-checks'

/**
 * The one place that reads a failed request (PRD §4.4). Screens ask questions in words ("is it a field
 * problem?", "how long to wait?") and get sentences back, instead of checking status codes themselves.
 */

/** Codes that mean something was wrong with what the person entered: the message is the whole story. */
const inputMessages: Partial<Record<ApiErrorCode, string>> = {
  INVALID_CREDENTIALS: 'That email and password don’t match. Check them and try again.',
  OTP_INVALID: "That code doesn't match. Check the email and try again.",
  OTP_EXPIRED: 'That code has expired. Send a new code and use the latest one.',
  UNSUPPORTED_FORMAT: 'This file type isn’t supported.',
  FILE_TOO_LARGE: 'This photo is over 5 MB.',
}

/** The server's message for each field it rejected, or undefined if it named none. */
export function fieldErrorsOf(error: unknown): Record<string, string> | undefined {
  if (!error) return undefined
  const fields = toApiError(error).fieldErrors
  return fields && Object.keys(fields).length > 0 ? fields : undefined
}

export function fieldError(error: unknown, field: string): string | null {
  return fieldErrorsOf(error)?.[field] ?? null
}

/** What was wrong with the input, from a field the server named or a code about the input; else null. */
export function inputProblem(error: unknown, field?: string): string | null {
  if (!error) return null
  const fields = fieldErrorsOf(error)
  const own = field ? fields?.[field] : fields && Object.values(fields)[0]
  return own ?? inputMessages[toApiError(error).code as ApiErrorCode] ?? null
}

/** Seconds to wait when the server says to slow down (a minute if it doesn't say); undefined otherwise. */
export function waitSeconds(error: unknown): number | undefined {
  const e = toApiError(error)
  if (e.status !== 429 && e.code !== 'RATE_LIMITED') return undefined
  return e.retryAfterSeconds ?? 60
}

/** "a minute", "5 minutes": never less than a minute, so it doesn't read as "try now". */
export function waitText(seconds = 60): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  return minutes === 1 ? 'a minute' : `${minutes} minutes`
}

/** Why it failed and what to do next, in one or two short sentences. */
export function errorReason(error: unknown): string {
  const e = toApiError(error)
  if (e.kind === 'network' || e.kind === 'timeout') return 'Check your connection and try again.'
  const wait = waitSeconds(e)
  if (wait !== undefined) return `That’s a lot in a short time. Wait ${waitText(wait)}, then try again.`
  if (e.code === 'SERVICE_UNAVAILABLE') return 'NextOwn is busy right now. Try again in a moment.'
  if (e.status !== undefined && e.status >= 500) return 'Something went wrong on our side. Try again in a moment.'
  // Either person may have blocked the other; the sentence doesn't say which (ruling R7-4)
  if (e.code === 'BLOCKED') return 'You can’t message or make offers with this person.'
  if (e.status === 403) return 'Your account can’t do this right now.'
  return 'Try again.'
}

/**
 * Any failed request as a sentence a person can act on. `failed` says what didn't happen ("Your comment
 * wasn’t posted."); the reason and the next step are added here. A problem with the input comes back in its
 * own words instead. Pass `field` to accept only that field's message.
 */
export function errorMessage(error: unknown, failed?: string, { field }: { field?: string } = {}): string {
  return inputProblem(error, field) ?? [failed, errorReason(error)].filter(Boolean).join(' ')
}

const tooLarge = 'This photo is over 5 MB, even after resizing. Try another one.'

/**
 * Why one photo didn't upload, shown on that photo (roadmap Phase 3): too big (prepared over 5 MB on the device,
 * or a 413), not a usable image (422), or storage down (503). Anything else reads as any other failure.
 */
export function photoProblem(error: unknown): string {
  // Thrown by lib/images/compress before uploading; matched by name so this module doesn't import it
  if (error instanceof Error && error.name === 'PhotoTooLargeError') return tooLarge
  const { status } = toApiError(error)
  if (status === 413) return tooLarge
  if (status === 422) return 'We couldn’t use this photo. Use a JPG, PNG or WebP image.'
  if (status === 503) return 'Photo uploads aren’t working right now. Try again in a few minutes.'
  return errorMessage(error, 'This photo didn’t upload.')
}

/** Which auth screen a request came from: a sign-up and a sign-in read the same codes differently. */
export type AuthStep = 'sign-in' | 'sign-up' | 'verify' | 'forgot' | 'reset'

/** What went wrong on an auth screen, so it can offer the right way on (e.g. "Create an account instead"). */
export type AuthProblemKind =
  'no-account' | 'wrong-password' | 'existing-account' | 'wrong-code' | 'code-expired' | 'code-sent-recently'

export type AuthProblem = { kind: AuthProblemKind; title: string; message: string }

const authProblems: Record<AuthProblemKind, Omit<AuthProblem, 'kind'>> = {
  'no-account': {
    title: 'No account for this email',
    message: 'Check the spelling, or create an account with this email.',
  },
  'wrong-password': {
    title: 'Check your email and password',
    message: 'That email and password don’t match. Check them and try again.',
  },
  'existing-account': {
    title: 'This email already has an account',
    message: 'Sign in instead, or reset your password if you’ve forgotten it.',
  },
  'wrong-code': {
    title: 'That code doesn’t work',
    message: 'That code doesn’t work. Check the latest email, or send a new code.',
  },
  'code-expired': {
    title: 'That code has expired',
    message: 'Codes only last a short while. Send a new code, then use the one in the latest email.',
  },
  'code-sent-recently': {
    title: 'Check your email',
    message: 'We sent a code recently. Check your email, then try again in a minute.',
  },
}

function authProblemKind(error: unknown, step: AuthStep): AuthProblemKind | null {
  const e = toApiError(error)
  if (e.code === 'ACCOUNT_NOT_FOUND') return 'no-account'
  // Codes the server sends since 2026-12-28 (backend question 3)
  if (e.code === 'INVALID_CREDENTIALS') return step === 'sign-up' ? 'existing-account' : 'wrong-password'
  if (e.code === 'OTP_INVALID') return 'wrong-code'
  if (e.code === 'OTP_EXPIRED') return 'code-expired'
  // A resend on cooldown: the current code still works (the 429 hands its token back, question 4)
  if (
    e.code === 'EMAIL_VERIFICATION_RESEND_LIMIT' ||
    e.code === 'PASSWORD_RESET_RESEND_LIMIT' ||
    (e.status === 429 && typeof e.details?.challengeToken === 'string')
  ) {
    return 'code-sent-recently'
  }
  // Before the codes above, every one of these was a 401 AUTH_REQUIRED; still read that way
  if (e.status === 401 && e.code === 'AUTH_REQUIRED') {
    if (step === 'sign-in') return 'wrong-password'
    // Sign-up with an email that has a verified account and a different password
    if (step === 'sign-up') return 'existing-account'
    if (step === 'verify' || step === 'reset') return 'wrong-code'
  }
  return null
}

/**
 * What went wrong on an auth screen, with a title and a sentence, or null to fall back to `errorMessage`.
 * Since 2026-12-28 the server names a wrong password (`INVALID_CREDENTIALS`) and a wrong or expired code
 * (`OTP_INVALID`, `OTP_EXPIRED`). An older 401 `AUTH_REQUIRED` is still read by screen. A missing account is a
 * 401 from sign-in and a 404 from asking for a verification code; both read the same.
 */
/** The words for an auth problem the screen found itself (e.g. a reset code for an email without an account). */
export function authProblemFor(kind: AuthProblemKind): AuthProblem {
  return { kind, ...authProblems[kind] }
}

export function authProblem(error: unknown, step: AuthStep): AuthProblem | null {
  if (!error) return null
  const kind = authProblemKind(error, step)
  return kind ? authProblemFor(kind) : null
}
