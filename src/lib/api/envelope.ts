import type { z } from 'zod'
import { ApiError } from '@/lib/api/api-error'

/** A response that broke the agreed shape: fail with one clear error instead of a broken screen later. */
function contractMismatch(where: string, detail: string) {
  return new ApiError({ kind: 'http', code: 'CONTRACT_MISMATCH', message: `${where}: ${detail}` })
}

/**
 * The payload of a successful response. The API wraps every JSON success as `{ success, data, request_id }`.
 * SDK results type `data` as optional (their error branch); with `throwOnError` it is always there, so a
 * missing body is a contract break, not a normal case.
 */
export function unwrap<T>(res: { data?: { data: T; success?: boolean; request_id?: string } }): T {
  if (!res.data) throw contractMismatch('Response', 'the body is missing')
  return res.data.data
}

/**
 * Checks a response the OpenAPI document doesn't describe yet against our hand-written schema
 * (src/lib/api/contract-gaps.ts). `where` names the call, e.g. "POST /auth/session".
 */
export function parseGap<S extends z.ZodType>(schema: S, value: unknown, where: string): z.infer<S> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  const path = issue?.path.length ? issue.path.join('.') : 'body'
  throw contractMismatch(where, `${path}: ${issue?.message ?? 'unexpected shape'}`)
}

/**
 * The payload of a response the OpenAPI document types as `unknown` (some auth responses). Pass the result
 * to `parseGap` with its contract-gaps schema. No body, or a body without the envelope, gives `undefined`.
 */
export function unwrapUnknown(res: { data?: unknown }): unknown {
  const body = res.data
  if (typeof body === 'object' && body !== null && 'data' in body) return body.data
  return undefined
}
