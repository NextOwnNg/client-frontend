import type { RequestHandler } from 'msw'
import type { Area } from '@/lib/features'

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * Which area each mock route belongs to, by method and path (after /api/v1). The first match wins, so the
 * specific routes come before the general ones (e.g. `/listings/promoted` before `/listings/:slug`).
 */
const RULES: [Area, RegExp, Method[]?][] = [
  ['promotion', /^\/listings\/promoted$/],
  ['promotion', /^\/listings\/[^/]+\/promotion$/],
  ['promotion', /^\/promotions(\/|$)/],
  ['promotion', /^\/mock-checkout(\/|$)/],
  ['auth', /^\/auth\//],
  ['auth', /^\/me$/],
  ['auth', /^\/me\/delete-request$/],
  ['catalog', /^\/(config|cities|categories)$/],
  ['selling', /^\/me\/listings(\/|$)/],
  ['selling', /^\/listings$/, ['POST']],
  ['selling', /^\/listings\/[^/]+$/, ['PATCH', 'DELETE']],
  ['selling', /^\/listings\/[^/]+\/(publish|close|renew)$/],
  ['discovery', /^\/listings(\/suggest|\/[^/]+)?$/, ['GET']],
  ['discovery', /^\/users\/[^/]+(\/listings)?$/],
  ['media', /^\/media(\/|$)/],
  ['offers', /^\/offers(\/|$)/],
  ['offers', /^\/me\/items$/],
  ['meetings', /^\/transactions\/[^/]+\/(meeting|cancellation)(\/|$)/],
  ['reviews', /^\/transactions\/[^/]+\/reviews?$/],
  ['transactions', /^\/transactions(\/|$)/],
  ['myReviews', /^\/me\/reviews$/],
  ['myReports', /^\/me\/reports$/],
  ['reports', /^\/reports(\/|$)/],
  ['saved', /^\/saved(\/|$)/],
  ['feed', /^\/feed(\/|$)/],
  ['messages', /^\/conversations(\/|$)/],
  ['notifications', /^\/notifications(\/|$)/],
  ['blocks', /^\/me\/blocks(\/|$)/],
  ['appeals', /^\/me\/appeal$/],
]

const assigned = new WeakMap<RequestHandler, Area>()

/** Puts a handler in an area its path alone wouldn't give (e.g. a `/reports` handler that serves the feed). */
export function assignArea<H extends RequestHandler>(handler: H, area: Area): H {
  assigned.set(handler, area)
  return handler
}

/** The area a mock handler answers for, or null if no rule covers it (a test keeps that list empty). */
export function areaOf(handler: RequestHandler): Area | null {
  const explicit = assigned.get(handler)
  if (explicit) return explicit
  const info = handler.info as { method?: unknown; path?: unknown }
  if (typeof info.path !== 'string' || typeof info.method !== 'string') return null
  const path = info.path.replace(/^.*?\/api\/v1(?=\/)/, '')
  const method = info.method.toUpperCase() as Method
  const rule = RULES.find(([, pattern, methods]) => pattern.test(path) && (!methods || methods.includes(method)))
  return rule?.[0] ?? null
}
