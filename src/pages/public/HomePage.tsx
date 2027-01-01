import { lazy, Suspense } from 'react'
import { useAreaSheet } from '@/components/layout/use-area-sheet'
import { Seo } from '@/components/seo/Seo'
import { useRuntimeConfig } from '@/features/config/api'
import { CategoryShortcuts } from '@/features/home/components/CategoryShortcuts'
import { ExampleSum } from '@/features/home/components/ExampleSum'
import { HeroActions } from '@/features/home/components/HeroActions'
import { HomeSearch } from '@/features/home/components/HomeSearch'
import { HowItWorks } from '@/features/home/components/HowItWorks'
import { TradeRoutes } from '@/features/home/components/TradeRoutes'
import { RecentListings } from '@/features/listings/components/RecentListings'
import { copy } from '@/lib/copy/copy'
import { siteOrigin } from '@/lib/seo/origin'
import { useUiStore } from '@/stores/ui'

// Home is in the entry chunk, so the button loads separately
const BackToTop = lazy(() => import('@/components/layout/BackToTop').then((m) => ({ default: m.BackToTop })))

/** UX-01 Home: the promise, a search, the ways to trade, one worked example, and what's listed nearby. */
export function HomePage() {
  const { data: config, isError: configFailed, refetch: refetchConfig } = useRuntimeConfig()
  const areaIds = useUiStore((s) => s.areaIds)
  const setAreaIds = useUiStore((s) => s.setAreaIds)
  const areaSheet = useAreaSheet()

  return (
    <>
      <Seo description={copy.supportingLine} canonical={`${siteOrigin()}/`} />

      <div className="flex flex-col gap-10 desktop:gap-14">
        <section className="grid gap-6 desktop:grid-cols-[minmax(0,1fr)_26rem] desktop:items-center desktop:gap-16 desktop:py-6">
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <h1 className="text-h2 text-ink tablet:text-h1 desktop:text-display">{copy.hero}</h1>
              <p className="max-w-xl text-body text-muted">{copy.supportingLine}</p>
            </div>
            <HomeSearch />
            <TradeRoutes />
            <HeroActions />
          </div>
          <ExampleSum />
        </section>

        <RecentListings
          areaIds={areaIds}
          config={config}
          onChooseArea={areaSheet.open}
          onPreloadArea={areaSheet.preload}
          onAllAreas={() => setAreaIds([])}
        />

        <CategoryShortcuts
          categories={config?.categories}
          onRetry={!config && configFailed ? () => void refetchConfig() : undefined}
        />

        <HowItWorks />
      </div>
      {areaSheet.sheet}
      <Suspense fallback={null}>
        <BackToTop />
      </Suspense>
    </>
  )
}
