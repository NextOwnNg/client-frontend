import { describe, expect, it } from 'vitest'
import { toBlockedPeople } from '@/features/trust/block-dto'

const amaka = { id: 'u-amaka', displayName: 'Amaka N.', blockedAt: '2026-12-29T10:00:00.000Z' }

describe('the blocked list (GET /me/blocks, undocumented)', () => {
  it('reads a list of people', () => {
    expect(toBlockedPeople([amaka])).toEqual([amaka])
  })

  it('reads a page of people', () => {
    expect(toBlockedPeople({ items: [amaka], nextCursor: null })).toEqual([amaka])
  })

  it('reads the other names a block might use, and a photo', () => {
    expect(
      toBlockedPeople([
        { userId: 'u-chidi', displayName: 'Chidi O.', createdAt: '2026-12-28T10:00:00.000Z' },
        {
          user: { id: 'u-zainab', displayName: 'Zainab M.', avatarUrl: 'https://media.example/z.webp' },
          createdAt: '2026-12-27T10:00:00.000Z',
        },
      ]),
    ).toEqual([
      { id: 'u-chidi', displayName: 'Chidi O.', blockedAt: '2026-12-28T10:00:00.000Z' },
      {
        id: 'u-zainab',
        displayName: 'Zainab M.',
        avatarUrl: 'https://media.example/z.webp',
        blockedAt: '2026-12-27T10:00:00.000Z',
      },
    ])
  })

  it('skips an entry it can’t read, and reads anything else as nobody', () => {
    expect(toBlockedPeople([{ nope: true }, amaka])).toEqual([amaka])
    expect(toBlockedPeople('nope')).toEqual([])
  })
})
