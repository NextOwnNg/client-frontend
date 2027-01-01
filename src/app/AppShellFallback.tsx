import { Logo } from '@/components/brand/Logo'
import { PageSkeleton } from '@/components/ui/Skeletons'

/**
 * What a first visit shows while the page's own code loads: the header's frame and a loading page, in place of a
 * blank screen. It matches the static placeholder in index.html, so the hand-over from one to the other is seamless.
 */
export function AppShellFallback() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-surface/95">
        <div className="mx-auto flex h-14 w-full max-w-content items-center px-4 tablet:px-6 desktop:h-16">
          <span className="-ml-1 p-1">
            <Logo height={26} className="desktop:hidden" />
            <Logo height={32} className="hidden desktop:block" />
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-content flex-1 px-4 pt-4 pb-8 tablet:px-6 desktop:pt-8">
        <PageSkeleton label="Loading the page" />
      </main>
    </div>
  )
}
