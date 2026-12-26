import type { ReactNode } from 'react'

/**
 * A small spinner in the text colour, using HeroUI's spinner CSS (spin stops under reduced motion).
 * Plain SVG, so first-load buttons can use it without pulling in HeroUI's JavaScript.
 */
export function Spinner() {
  return (
    <svg
      data-slot="spinner"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="spinner spinner--sm spinner--current"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/** A button's content: its label, or a spinner and what is happening ("Saving…") while pending. */
export function PendingContent({
  pending,
  pendingLabel,
  children,
}: {
  pending: boolean | undefined
  pendingLabel: string | undefined
  children: ReactNode
}) {
  if (!pending) return children
  return (
    <>
      <Spinner />
      {pendingLabel ?? children}
    </>
  )
}
