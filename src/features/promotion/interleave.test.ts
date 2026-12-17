import { describe, expect, it } from 'vitest'
import { interleave } from '@/features/promotion/interleave'

const posts = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`)

describe('interleave', () => {
  it('puts one sponsored item after every fifth post, each used once', () => {
    const slots = interleave(posts(12), ['s1', 's2', 's3'])

    expect(slots).toHaveLength(14)
    expect(slots[5]).toEqual({ kind: 'sponsored', item: 's1' })
    expect(slots[11]).toEqual({ kind: 'sponsored', item: 's2' })
    expect(slots.filter((s) => s.kind === 'sponsored')).toHaveLength(2)
    expect(slots.filter((s) => s.kind === 'post').map((s) => s.item)).toEqual(posts(12))
  })

  it('adds none to fewer than five posts', () => {
    expect(interleave(posts(4), ['s1']).every((s) => s.kind === 'post')).toBe(true)
  })

  it('leaves the posts unchanged when nothing is sponsored', () => {
    expect(interleave(posts(10), [])).toEqual(posts(10).map((item) => ({ kind: 'post', item })))
  })

  it('never puts two sponsored items in a row', () => {
    const slots = interleave(posts(20), ['s1', 's2', 's3', 's4'], 1)

    slots.forEach((s, i) => {
      if (s.kind === 'sponsored') expect(slots[i - 1]?.kind).toBe('post')
    })
  })
})
