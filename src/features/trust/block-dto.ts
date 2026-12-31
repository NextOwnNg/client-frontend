import { warnShape } from '@/lib/api/shape-warning'
import type { BlockedPerson } from '@/types/api'

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)
const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null

/** One block, from the names it might use: the person flat or under `user`/`blockedUser`, and when. */
function toBlockedPerson(raw: unknown): BlockedPerson | null {
  const entry = record(raw)
  if (!entry) return null
  const person = record(entry.user) ?? record(entry.blockedUser) ?? entry
  const id = text(person.id) ?? text(entry.userId) ?? text(entry.blockedId)
  const displayName = text(person.displayName)
  const blockedAt = text(entry.blockedAt) ?? text(entry.createdAt)
  if (!id || !displayName || !blockedAt) return null
  const avatarUrl = text(person.avatarUrl)
  return { id, displayName, ...(avatarUrl && { avatarUrl }), blockedAt }
}

/**
 * `GET /me/blocks` has no documented response. Read a list (or `{ items }`) of blocks, skipping entries that
 * can't be read; anything else is nobody.
 */
export function toBlockedPeople(raw: unknown): BlockedPerson[] {
  const list = Array.isArray(raw) ? raw : record(raw)?.items
  if (!Array.isArray(list)) {
    warnShape('GET /me/blocks', raw)
    return []
  }
  const people = list.map(toBlockedPerson)
  if (people.includes(null)) warnShape('GET /me/blocks entry', list)
  return people.filter((p): p is BlockedPerson => p !== null)
}
