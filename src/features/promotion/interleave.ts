export type Slot<P, S> = { kind: 'post'; item: P } | { kind: 'sponsored'; item: S }

/**
 * Posts with one sponsored item after every `every`th post. Each sponsored item is used at most once, so a
 * short list or no sponsored items leaves the posts as they are; a sponsored item always follows a post.
 */
export function interleave<P, S>(posts: P[], sponsored: S[], every = 5): Slot<P, S>[] {
  const step = Math.max(1, Math.floor(every))
  const slots: Slot<P, S>[] = []
  let used = 0
  posts.forEach((item, i) => {
    slots.push({ kind: 'post', item })
    if ((i + 1) % step === 0 && used < sponsored.length) slots.push({ kind: 'sponsored', item: sponsored[used++]! })
  })
  return slots
}
