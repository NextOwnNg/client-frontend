import { useState } from 'react'
import { cx } from '@/lib/cx'
import { AVATAR_FALLBACK } from '@/lib/fallback-images'

const sizes = {
  md: 'size-10',
  lg: 'size-16',
} as const

/**
 * The person's photo, or the fallback picture when there's none or it fails to load (ruling R7-7).
 * Decorative: the name is always shown beside it.
 */
export function Avatar({
  src,
  size = 'md',
  className,
}: {
  /** Whose photo. Not drawn (the fallback is the same for everyone); callers show the name beside it. */
  name: string
  src?: string
  size?: keyof typeof sizes
  className?: string
}) {
  const [failed, setFailed] = useState<string | null>(null)
  const photo = src && failed !== src ? src : null

  return (
    <span
      aria-hidden
      className={cx(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-mint',
        sizes[size],
        className,
      )}
    >
      <img
        // A new key per source, so a failed photo's error never lands on the fallback
        key={photo ?? 'fallback'}
        src={photo ?? AVATAR_FALLBACK}
        alt=""
        loading="lazy"
        decoding="async"
        onError={photo ? () => setFailed(photo) : undefined}
        className="size-full object-cover"
      />
    </span>
  )
}
