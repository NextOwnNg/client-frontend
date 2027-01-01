import { CalendarDays, Flag, PackageOpen, UserX } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { BackToTop } from '@/components/layout/BackToTop'
import { Avatar } from '@/components/domain/Avatar'
import { AvatarLink } from '@/components/domain/AvatarLink'
import { AreaLabel, TrustModule } from '@/components/domain/TrustModule'
import { Seo } from '@/components/seo/Seo'
import { ButtonLink, PlainButton } from '@/components/ui/Button'
import { ListingRowSkeleton, ListingTileSkeleton } from '@/components/ui/Skeletons'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { usePublicProfile, useUserListings } from '@/features/account/api'
import { ListingRow, ListingTile } from '@/features/listings/components/ListingCards'
import { BlockButton } from '@/features/trust/components/BlockButton'
import { breakpoints, useMediaQuery } from '@/hooks/useMediaQuery'
import { isNotFound } from '@/lib/api/error-checks'
import { formatMonthYear } from '@/lib/time/time'
import { useSessionStore } from '@/stores/session'
import type { PublicProfile } from '@/types/api'

const grid = 'grid grid-cols-1 gap-3 tablet:grid-cols-2 tablet:gap-4 desktop:grid-cols-2 wide:grid-cols-3'

/**
 * UX-25 public profile (FE-PRF-01): accountable facts only. Never a phone number or an exact location, and
 * the rating always carries its count. Sidebar and listings side by side from 1024px.
 */
export function ProfilePage() {
  const { id = '' } = useParams()
  const { data: profile, error, isPending, refetch } = usePublicProfile(id)

  if (!profile && !isPending && isNotFound(error)) {
    return (
      <>
        <Seo title="Person not found" noindex />
        <EmptyState
          icon={UserX}
          title="We couldn't find that person"
          body="The link may be mistyped, or the account is no longer active."
          action={<ButtonLink to="/explore">Explore items</ButtonLink>}
        />
      </>
    )
  }

  // The listings come from their own request: they load alongside the profile, and still show if the profile
  // fails (as staging's GET /users/:id did until the backend fixed it, 2026-12-28). They stay in one place in
  // the tree, so moving from loading to loaded doesn't fetch them again.
  return (
    <div className="flex flex-col gap-8 desktop:grid desktop:grid-cols-[20rem_minmax(0,1fr)] desktop:items-start desktop:gap-10">
      {profile && (
        <Seo
          title={profile.displayName}
          description={`${profile.displayName} trades on NextOwn in ${profile.areaName}.`}
          canonical={`/users/${profile.id}`}
        />
      )}
      <div className="flex flex-col gap-2 desktop:sticky desktop:top-24">
        {isPending ? (
          <ProfileCardSkeleton />
        ) : profile ? (
          <>
            <ProfileCard profile={profile} />
            <SafetyActions person={profile} />
          </>
        ) : (
          <ErrorState title="We couldn't load this profile" onRetry={() => void refetch()} />
        )}
      </div>
      <ActiveListings userId={id} name={profile?.displayName ?? 'this member'} />
      {profile && <BackToTop />}
    </div>
  )
}

/** `href`: where the photo and name lead (your own card on Profile opens your public profile). */
export function ProfileCard({ profile, href }: { profile: PublicProfile; href?: string }) {
  return (
    <section
      aria-labelledby="profile-name"
      className="flex flex-col gap-4 rounded-card border border-border bg-surface p-5"
    >
      <div className="flex items-center gap-4">
        {href ? (
          <AvatarLink to={href} name={profile.displayName} src={profile.avatarUrl} size="lg" />
        ) : (
          <Avatar name={profile.displayName} src={profile.avatarUrl} size="lg" />
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="profile-name" className="truncate text-h2 text-ink">
            {href ? (
              <Link to={href} className="underline-offset-4 hover:underline">
                {profile.displayName}
              </Link>
            ) : (
              profile.displayName
            )}
          </h1>
          <AreaLabel name={profile.areaName} />
        </div>
      </div>
      <p className="flex items-center gap-1.5 text-compact text-muted">
        <CalendarDays aria-hidden className="size-4" />
        Member since {formatMonthYear(profile.memberSince)}
      </p>
      <div className="border-t border-border pt-3">
        <TrustModule
          emailConfirmed={profile.emailConfirmed}
          reviewCount={profile.reviewCount}
          rating={profile.rating}
        />
      </div>
    </section>
  )
}

/** The profile card's shape while it loads, in Mint so it shows against the page, so nothing shifts on arrival. */
function ProfileCardSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading profile"
      className="flex flex-col gap-4 rounded-card border border-border bg-surface p-5"
    >
      <div className="flex items-center gap-4">
        <div className="size-16 shrink-0 animate-pulse rounded-full bg-mint" />
        <div className="flex flex-1 flex-col gap-2">
          <div className="h-6 w-2/3 animate-pulse rounded bg-mint" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-mint" />
        </div>
      </div>
      <div className="h-4 w-1/2 animate-pulse rounded bg-mint" />
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <div className="h-4 w-3/4 animate-pulse rounded bg-mint" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-mint" />
      </div>
    </div>
  )
}

/** FE-TRU-01/02: report anyone; block them once signed in. Never on your own profile. */
function SafetyActions({ person }: { person: PublicProfile }) {
  const viewerId = useSessionStore((s) => s.userId)
  if (viewerId === person.id) return null
  return (
    <div className="flex flex-wrap gap-x-2">
      <Link
        to={`/report/user/${person.id}`}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-compact font-semibold text-muted underline-offset-4 hover:text-ink hover:underline"
      >
        <Flag aria-hidden className="size-4" />
        Report {person.displayName}
      </Link>
      {viewerId && <BlockButton person={person} />}
    </div>
  )
}

function ActiveListings({ userId, name }: { userId: string; name: string }) {
  const tiles = useMediaQuery(breakpoints.tablet)
  const { data, isPending, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } =
    useUserListings(userId)
  const items = data?.pages.flatMap((p) => p.items) ?? []
  const total = data?.pages[0]?.total ?? items.length

  return (
    <section aria-labelledby="listings-heading" className="flex flex-col gap-4">
      <h2 id="listings-heading" className="text-h3 text-ink">
        Active listings {data && <span className="tabular font-normal text-muted">{total}</span>}
      </h2>
      {isPending ? (
        <div aria-busy="true" aria-label="Loading listings" className={grid}>
          {Array.from({ length: 2 }, (_, i) =>
            tiles ? <ListingTileSkeleton key={i} /> : <ListingRowSkeleton key={i} />,
          )}
        </div>
      ) : isError && !data ? (
        <ErrorState title="We couldn't load these listings" onRetry={() => void refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={PackageOpen}
          title="No active listings right now"
          body={`When ${name} lists something, it will show up here.`}
          action={
            <ButtonLink to="/explore" variant="secondary">
              Explore other items
            </ButtonLink>
          }
        />
      ) : (
        <>
          <ul aria-label="Active listings" className={grid}>
            {items.map((listing) => (
              <li key={listing.id} className="min-w-0">
                {tiles ? <ListingTile listing={listing} /> : <ListingRow listing={listing} />}
              </li>
            ))}
          </ul>
          {isFetchNextPageError && (
            <p role="alert" className="text-center text-compact text-muted">
              We couldn't load more listings. Try again.
            </p>
          )}
          {hasNextPage && (
            <div className="flex justify-center py-2">
              <PlainButton
                variant="secondary"
                pending={isFetchingNextPage}
                pendingLabel="Loading…"
                onClick={() => void fetchNextPage()}
              >
                Show more
              </PlainButton>
            </div>
          )}
        </>
      )}
    </section>
  )
}
