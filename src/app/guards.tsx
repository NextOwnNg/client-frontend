import { useEffect } from 'react'
import {
  Navigate,
  NavigationType,
  Outlet,
  useLocation,
  useNavigate,
  useNavigationType,
  useSearchParams,
} from 'react-router'
import { PageSkeleton } from '@/components/ui/Skeletons'
import { loginPath, onboardingPath, safeNext } from '@/lib/auth/next'
import { useSessionStore } from '@/stores/session'

/** A full loading page, not a lone spinner, so the footer doesn't jump up while the session is checked. */
function SessionPending() {
  return <PageSkeleton label="Checking your session" />
}

/**
 * Member routes (PRD §6.3). A guest goes to sign in with `next`, a new member finishes onboarding first.
 * Hiding is never security: the API refuses the requests either way.
 */
export function RequireAuth({ allowNew = false }: { allowNew?: boolean }) {
  const status = useSessionStore((s) => s.status)
  const onboarded = useSessionStore((s) => s.onboarded)
  const expired = useSessionStore((s) => s.expired)
  const { pathname, search, hash } = useLocation()
  const here = pathname + search + hash

  if (status === 'unknown') return <SessionPending />
  // An expired session keeps the page behind its sign-in prompt until the person chooses
  if (status === 'guest' && expired) return <Outlet />
  // While the next page's code loads, the page stays in its loading state instead of going empty
  if (status === 'guest') return <Redirecting to={loginPath(here)} />
  if (!onboarded && !allowNew) return <Redirecting to={onboardingPath(here)} />
  return <Outlet />
}

/**
 * Sign-in pages: someone already signed in carries straight on to where they were going. Arriving by going
 * Back is different: the sign-in page is behind them, so Back keeps going past it.
 */
export function RedirectIfAuthed() {
  const status = useSessionStore((s) => s.status)
  const onboarded = useSessionStore((s) => s.onboarded)
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const { key } = useLocation()
  // POP is Back or Forward; "default" is the visit's first page, which has nothing behind it
  const backedInto = navigationType === NavigationType.Pop && key !== 'default'
  const member = status === 'member'

  useEffect(() => {
    if (member && backedInto) void navigate(-1)
  }, [member, backedInto, navigate])

  if (!member) return <Outlet />
  if (backedInto) return <SessionPending />
  return <Redirecting to={onboarded ? next : onboardingPath(next)} />
}

function Redirecting({ to }: { to: string }) {
  return (
    <>
      <Navigate to={to} replace />
      <SessionPending />
    </>
  )
}
