import { describe, expect, it } from 'vitest'
import { originFromBaseUrl, resolveApiMode } from '@/lib/api-mode'

describe('resolveApiMode', () => {
  it('uses VITE_API_MODE when it is valid', () => {
    expect(resolveApiMode({ VITE_API_MODE: 'hybrid' })).toBe('hybrid')
    expect(resolveApiMode({ VITE_API_MODE: 'live', VITE_USE_MOCK_API: 'true' })).toBe('live')
  })

  it('falls back to the old flag so existing deployments keep working', () => {
    expect(resolveApiMode({ VITE_USE_MOCK_API: 'true' })).toBe('mock')
    expect(resolveApiMode({})).toBe('live')
  })

  it('rejects an unknown mode instead of guessing', () => {
    expect(() => resolveApiMode({ VITE_API_MODE: 'staging' })).toThrow(/VITE_API_MODE/)
  })
})

describe('originFromBaseUrl', () => {
  it('derives the origin from a base URL ending in /api/v1', () => {
    expect(originFromBaseUrl('/api/v1')).toBe('')
    expect(originFromBaseUrl('https://api.example.com/api/v1/')).toBe('https://api.example.com')
  })

  it('refuses a base URL without the /api/v1 prefix', () => {
    expect(() => originFromBaseUrl('/api')).toThrow(/\/api\/v1/)
  })
})
