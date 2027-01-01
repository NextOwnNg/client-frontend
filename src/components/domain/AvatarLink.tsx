import type { ComponentProps } from 'react'
import { Link } from 'react-router'
import { Avatar } from '@/components/domain/Avatar'

/**
 * A person's photo that opens their profile on a tap, beside a name that links there too. The name is the link
 * screen readers and keyboards use, so this one is skipped by both instead of being announced twice.
 */
export function AvatarLink({ to, ...avatar }: { to: string } & ComponentProps<typeof Avatar>) {
  return (
    <Link
      to={to}
      tabIndex={-1}
      aria-hidden
      className="shrink-0 rounded-full transition-opacity duration-120 pointer-fine:hover:opacity-85"
    >
      <Avatar {...avatar} />
    </Link>
  )
}
