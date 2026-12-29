const warned = new Set<string>()

/**
 * A response the OpenAPI document doesn't describe came back in a shape the client doesn't know. The caller
 * falls back; this tells developers once per `where` (never in tests or production).
 */
export function warnShape(where: string, value: unknown) {
  if (!import.meta.env.DEV || import.meta.env.MODE === 'test' || warned.has(where)) return
  warned.add(where)
  console.warn(`[api] ${where} isn't the shape the client expects; falling back`, value)
}
