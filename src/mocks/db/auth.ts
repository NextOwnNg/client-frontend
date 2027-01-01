import { mockCatalog } from '@/mocks/catalog'
import { sellers } from '@/mocks/fixtures/listings'
import { SAMPLE_CODE } from '@/mocks/sample-code'
import type { Me, PublicProfile, PublicSeller } from '@/types/api'

/**
 * The mock API's accounts, codes and session: a stand-in for the server and its HttpOnly cookie.
 * FICTIONAL. In the browser the signed-in account is kept in the mock's own storage (no password or phone),
 * so a reload stays signed in; tests keep everything in memory and reset after each test.
 */

export { SAMPLE_CODE }
export const SAMPLE_MEMBER_ID = 'u-tolu'
export const SAMPLE_MEMBER_EMAIL = 'tolu@nextown.example'
/** Every seeded account signs in with this password. */
export const SAMPLE_PASSWORD = 'nextown-pilot'

const CODE_TTL_MS = 10 * 60_000
const RESEND_AFTER_SECONDS = 60
const MAX_ATTEMPTS = 5
const MAX_SIGN_IN_FAILURES = 5
const LOCK_SECONDS = 10 * 60
const STORAGE_KEY = 'nextown-mock-session'
const persistent = import.meta.env.MODE !== 'test'

/** The server's own fields: the password and the full phone never leave it. */
type Account = Me & { password: string; phone?: string; emailConfirmed: boolean }
/** A code for one purpose: confirming an email, or resetting a password. */
type Purpose = 'verify' | 'reset'
/** An emailed code, found by its opaque challenge token (the server's `challengeToken`). */
type Challenge = { purpose: Purpose; email: string; expiresAt: number; attempts: number; locked: boolean }

const memberSince = (id: string) => `2026-0${(id.length % 6) + 3}-12T09:00:00.000Z`

function seedAccounts(): Map<string, Account> {
  const seeded = sellers.map<Account>((s) => ({
    id: s.id,
    displayName: s.displayName,
    email: s.id === SAMPLE_MEMBER_ID ? SAMPLE_MEMBER_EMAIL : `${s.id.slice(2)}@nextown.example`,
    password: SAMPLE_PASSWORD,
    emailConfirmed: true,
    areaId: mockCatalog().areas.find((a) => a.name === s.areaName)?.id ?? null,
    interests: [],
    phoneLast4: '0001',
    onboarded: true,
    restricted: false,
    marketingOptIn: false,
    reviewCount: s.reviewCount,
    rating: s.rating,
    memberSince: memberSince(s.id),
    deletionRequestedAt: null,
  }))
  return new Map(seeded.map((a) => [a.id, a]))
}

let accounts = seedAccounts()
let challenges = new Map<string, Challenge>()
/** When each purpose last emailed each address: another code waits out RESEND_AFTER_SECONDS. */
let lastSent = new Map<string, number>()
let signInFailures = new Map<string, number>()
let sessionUserId: string | null = null
let rateLimitNext = false
/** The terms version `/me` and `/config` name, as staging does (2026-12-31). */
const TERMS_VERSION = '2026-10-pilot'
let termsVersion = TERMS_VERSION

const sentKey = (purpose: Purpose, email: string) => `${purpose}:${email}`
const byEmail = (email: string) => [...accounts.values()].find((a) => a.email === email)

function save() {
  if (!persistent) return
  try {
    const account = sessionUserId ? accounts.get(sessionUserId) : undefined
    if (!account) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(toMe(account)))
  } catch {
    // Storage unavailable: the mock session lasts until reload
  }
}

function load() {
  if (!persistent) return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const stored = JSON.parse(raw) as Me
    // A session saved before email sign-in has no email: start signed out
    if (!stored.email) return
    const known = accounts.get(stored.id)
    accounts.set(stored.id, {
      password: SAMPLE_PASSWORD,
      emailConfirmed: true,
      ...known,
      ...stored,
    })
    sessionUserId = stored.id
  } catch {
    // Corrupted entry: start signed out
  }
}
load()

/** Another code was asked for too soon. */
export type Cooldown = { ok: false; reason: 'cooldown'; retryAfterSeconds: number }
export type CodeCheck =
  | { ok: true; email: string }
  | { ok: false; reason: 'invalid' | 'expired' }
  | { ok: false; reason: 'locked'; retryAfterSeconds: number }
export type SessionStart =
  | { ok: true; kind: 'session'; user: Me }
  | { ok: true; kind: 'challenge'; token: string }
  | { ok: false; reason: 'not-found' | 'wrong-password' }
  | { ok: false; reason: 'locked'; retryAfterSeconds: number }
  | Cooldown
export type SignInResult =
  | { ok: true; user: Me }
  | { ok: false; reason: 'invalid' | 'unconfirmed' }
  | { ok: false; reason: 'locked'; retryAfterSeconds: number }
const toMe = ({ password: _password, phone: _phone, emailConfirmed: _confirmed, ...me }: Account): Me => me
const newToken = () => `mock-challenge-${crypto.randomUUID()}`
/** Emails a code for `purpose`, unless one went out in the last minute. Returns its token. */
function sendCode(purpose: Purpose, email: string): { ok: true; token: string } | Cooldown {
  const now = Date.now()
  const key = sentKey(purpose, email)
  const last = lastSent.get(key)
  if (rateLimitNext) {
    rateLimitNext = false
    return { ok: false, reason: 'cooldown', retryAfterSeconds: RESEND_AFTER_SECONDS }
  }
  if (last !== undefined && now - last < RESEND_AFTER_SECONDS * 1000) {
    return {
      ok: false,
      reason: 'cooldown',
      retryAfterSeconds: Math.ceil((last + RESEND_AFTER_SECONDS * 1000 - now) / 1000),
    }
  }
  lastSent.set(key, now)
  // One live code per purpose and email: older tokens stop working
  for (const [token, c] of challenges) if (c.purpose === purpose && c.email === email) challenges.delete(token)
  const token = newToken()
  challenges.set(token, { purpose, email, expiresAt: now + CODE_TTL_MS, attempts: 0, locked: false })
  return { ok: true, token }
}
function checkCode(purpose: Purpose, token: string, code: string): CodeCheck {
  const entry = challenges.get(token)
  if (!entry || entry.purpose !== purpose) return { ok: false, reason: 'invalid' }
  if (entry.locked) return { ok: false, reason: 'locked', retryAfterSeconds: LOCK_SECONDS }
  if (entry.expiresAt <= Date.now()) return { ok: false, reason: 'expired' }
  if (code !== SAMPLE_CODE) {
    entry.attempts += 1
    if (entry.attempts >= MAX_ATTEMPTS) {
      entry.locked = true
      return { ok: false, reason: 'locked', retryAfterSeconds: LOCK_SECONDS }
    }
    return { ok: false, reason: 'invalid' }
  }
  challenges.delete(token)
  return { ok: true, email: entry.email }
}
function startSession(account: Account): Me {
  sessionUserId = account.id
  save()
  return toMe(account)
}

export const authDb = {
  termsVersion: () => termsVersion,
  /**
   * `POST /auth/session`, as the live server answers (Phase 1 plan "Live checks"): a verified account with the
   * right password gets a session; a new email (with `createAccount`) or an unverified one gets an emailed code.
   */
  startSession(email: string, password: string, createAccount = false): SessionStart {
    const failures = signInFailures.get(email) ?? 0
    if (rateLimitNext || failures >= MAX_SIGN_IN_FAILURES) {
      rateLimitNext = false
      return { ok: false, reason: 'locked', retryAfterSeconds: LOCK_SECONDS }
    }
    let account = byEmail(email)
    if (!account) {
      if (!createAccount) return { ok: false, reason: 'not-found' }
      account = {
        id: `u-new-${accounts.size}`,
        displayName: null,
        email,
        password,
        emailConfirmed: false,
        areaId: null,
        interests: [],
        phoneLast4: null,
        onboarded: false,
        restricted: false,
        marketingOptIn: false,
        reviewCount: 0,
        memberSince: new Date().toISOString(),
        deletionRequestedAt: null,
      }
      accounts.set(account.id, account)
    } else if (account.password !== password) {
      signInFailures.set(email, failures + 1)
      return { ok: false, reason: 'wrong-password' }
    }
    signInFailures.delete(email)
    if (!account.emailConfirmed) {
      const sent = sendCode('verify', email)
      return sent.ok ? { ok: true, kind: 'challenge', token: sent.token } : sent
    }
    return { ok: true, kind: 'session', user: startSession(account) }
  },
  /** Signs in with a password, for tests and the dev toolbar. */
  signIn(email: string, password: string): SignInResult {
    const result = authDb.startSession(email, password)
    if (result.ok)
      return result.kind === 'session' ? { ok: true, user: result.user } : { ok: false, reason: 'unconfirmed' }
    if (result.reason === 'locked') return result
    return { ok: false, reason: 'invalid' }
  },
  /** A fresh email code for an account, e.g. after a reload lost the token. Null if there's no account. */
  requestEmailCode(email: string): { ok: true; token: string } | Cooldown | null {
    if (!byEmail(email)) return null
    return sendCode('verify', email)
  },
  /** Another email code under the same token. Null for a token the mock doesn't know. */
  resendEmailCode(token: string): { ok: true } | Cooldown | null {
    const entry = challenges.get(token)
    if (entry?.purpose !== 'verify') return null
    const sent = sendCode('verify', entry.email)
    if (!sent.ok) return sent
    // The server keeps the token the person already has
    const fresh = challenges.get(sent.token)!
    challenges.delete(sent.token)
    challenges.set(token, fresh)
    return { ok: true }
  },
  verifyEmail(token: string, code: string): { ok: true; user: Me } | Exclude<CodeCheck, { ok: true }> {
    const check = checkCode('verify', token, code)
    if (!check.ok) return check
    const account = byEmail(check.email)
    if (!account) return { ok: false, reason: 'invalid' }
    account.emailConfirmed = true
    return { ok: true, user: startSession(account) }
  },
  /** A reset code. An email without an account gets a null token and the same screen (roadmap fact 5). */
  requestReset(email: string): { ok: true; token: string | null } | Cooldown {
    if (!byEmail(email)) return { ok: true, token: null }
    return sendCode('reset', email)
  },
  /** Another reset code, under a new token. Null for a token the mock doesn't know. */
  resendReset(token: string): { ok: true; token: string } | Cooldown | null {
    const entry = challenges.get(token)
    if (entry?.purpose !== 'reset') return null
    return sendCode('reset', entry.email)
  },
  completeReset(token: string, code: string, password: string): { ok: true } | Exclude<CodeCheck, { ok: true }> {
    const check = checkCode('reset', token, code)
    if (!check.ok) return check
    const account = byEmail(check.email)
    if (!account) return { ok: false, reason: 'invalid' }
    account.password = password
    signInFailures.delete(check.email)
    return { ok: true }
  },
  current(): Me | null {
    const account = sessionUserId ? accounts.get(sessionUserId) : undefined
    return account ? toMe(account) : null
  },

  /** Whether the signed-in account has its contact phone yet (onboarding needs one). */
  hasPhone(): boolean {
    const account = sessionUserId ? accounts.get(sessionUserId) : undefined
    return Boolean(account?.phoneLast4)
  },

  update(changes: Partial<Me> & { phone?: string }): Me | null {
    const account = sessionUserId ? accounts.get(sessionUserId) : undefined
    if (!account) return null
    const { phone, ...rest } = changes
    Object.assign(account, rest, phone && { phone, phoneLast4: phone.slice(-4) })
    save()
    return toMe(account)
  },

  signOut() {
    sessionUserId = null
    save()
  },

  publicProfile(id: string): PublicProfile | null {
    const account = accounts.get(id)
    if (!account?.onboarded) return null
    const seller = sellers.find((s) => s.id === id)
    return {
      id,
      displayName: account.displayName ?? seller?.displayName ?? 'Member',
      ...(account.avatarUrl && { avatarUrl: account.avatarUrl }),
      emailConfirmed: true,
      reviewCount: account.reviewCount,
      rating: account.rating,
      areaName: mockCatalog().areas.find((a) => a.id === account.areaId)?.name ?? seller?.areaName ?? '',
      memberSince: account.memberSince,
    }
  },

  /** The public card shown in offers and deals; a placeholder if the account is gone. */
  seller(id: string): PublicSeller {
    const profile = authDb.publicProfile(id)
    if (!profile) {
      return { id, displayName: 'Member', emailConfirmed: true, reviewCount: 0, areaName: '' }
    }
    const { memberSince: _memberSince, ...seller } = profile
    return seller
  },

  /** A new review moves the person's count and average, as the server would. */
  addReview(subjectId: string, rating: number) {
    const account = accounts.get(subjectId)
    if (!account) return
    const count = account.reviewCount
    account.rating = Math.round((((account.rating ?? rating) * count + rating) / (count + 1)) * 10) / 10
    account.reviewCount = count + 1
    if (subjectId === sessionUserId) save()
  },
}

/** Controls for the dev toolbar and tests. */
export const mockAuth = {
  signInAs(id: string) {
    if (!accounts.has(id)) return
    sessionUserId = id
    save()
  },
  /** The server forgets the session; the client still thinks it's signed in until its next request. */
  expireSession() {
    authDb.signOut()
  },
  /** A new terms version, so a test can tell the version is read from the server. */
  setTermsVersion(version: string) {
    termsVersion = version
  },
  setRestricted(restricted: boolean) {
    authDb.update({
      restricted,
      restriction: restricted ? { reason: 'Some of your recent listings are being reviewed.' } : undefined,
    })
  },
  rateLimitNextRequest() {
    rateLimitNext = true
  },
  /** Lets the next code go out at once, instead of after the 60-second wait. */
  clearCooldowns() {
    lastSent = new Map()
  },
  expireCodes() {
    for (const entry of challenges.values()) entry.expiresAt = 0
  },
  reset() {
    accounts = seedAccounts()
    challenges = new Map()
    lastSent = new Map()
    signInFailures = new Map()
    sessionUserId = null
    rateLimitNext = false
    termsVersion = TERMS_VERSION
  },
}

export const authLimits = { resendAfterSeconds: RESEND_AFTER_SECONDS }
