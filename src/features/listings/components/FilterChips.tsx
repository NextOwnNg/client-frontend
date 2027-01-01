import { Check, SlidersHorizontal, Timer, X } from 'lucide-react'
import {
  activeChips,
  countPanelFilters,
  defaultFilters,
  modeLabels,
  type ListingFilters,
  type ModeFilter,
} from '@/features/listings/filters'
import { chipBase, chipOff, chipOn } from '@/components/ui/control-styles'
import { cx } from '@/lib/cx'
import type { RuntimeConfig } from '@/types/api'
import { useRuntimeConfig } from '@/features/config/api'

/** A horizontal row that scrolls on phones and bleeds to the screen edge, so it reads as "more this way". */
export function ChipRow({
  label,
  className,
  children,
}: {
  /** Names the row as a group of related toggles for assistive tech. */
  label?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      role={label ? 'group' : undefined}
      aria-label={label}
      className={cx(
        '-mx-4 -my-1 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 py-1.5 tablet:-mx-6 tablet:px-6 [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {children}
    </div>
  )
}

const modes: ModeFilter[] = ['CASH', 'SWAP', 'QUICK_SELL']

/** For sale · Open to swap · Quick Sell toggles. They widen each other, so several can be on. */
export function ModeToggles({
  filters,
  onChange,
}: {
  filters: ListingFilters
  onChange: (next: ListingFilters) => void
}) {
  return (
    <>
      {modes.map((mode) => {
        const on = filters.modes.includes(mode)
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={on}
            onClick={() =>
              onChange({ ...filters, modes: on ? filters.modes.filter((m) => m !== mode) : [...filters.modes, mode] })
            }
            className={cx(chipBase, on ? chipOn : chipOff)}
          >
            {on ? (
              <Check aria-hidden className="size-4" strokeWidth={2.5} />
            ) : (
              mode === 'QUICK_SELL' && <Timer aria-hidden className="size-4 text-warning" />
            )}
            {modeLabels[mode]}
          </button>
        )
      })}
    </>
  )
}

export function FiltersButton({
  filters,
  onPress,
  onPreload,
}: {
  filters: ListingFilters
  onPress: () => void
  onPreload?: () => void
}) {
  const count = countPanelFilters(filters)
  return (
    <button
      type="button"
      onClick={onPress}
      onPointerEnter={onPreload}
      onTouchStart={onPreload}
      onFocus={onPreload}
      className={cx(chipBase, count ? chipOn : chipOff)}
    >
      <SlidersHorizontal aria-hidden className="size-4" />
      Filters
      {count > 0 && (
        <span className="tabular -mr-1 flex size-5 items-center justify-center rounded-full bg-action text-caption text-action-foreground">
          {count}
          <span className="sr-only"> active</span>
        </span>
      )}
    </button>
  )
}

const categoryOn = 'border-ink bg-ink text-paper pointer-fine:hover:bg-ink/90'

/**
 * Category toggles: several can be on, and they widen each other. "All" clears them and is on when none is
 * picked. The URL carries the choice, so a filtered view stays shareable.
 */
export function CategoryRail({
  filters,
  config,
  onChange,
}: {
  filters: ListingFilters
  config?: RuntimeConfig
  onChange: (next: ListingFilters) => void
}) {
  const { isError: configFailed, refetch: refetchConfig } = useRuntimeConfig()
  const none = filters.categories.length === 0
  const toggle = (id: string) =>
    onChange({
      ...filters,
      categories: filters.categories.includes(id)
        ? filters.categories.filter((c) => c !== id)
        : [...filters.categories, id],
    })

  return (
    <ChipRow label="Categories">
      <button
        type="button"
        aria-pressed={none}
        onClick={() => onChange({ ...filters, categories: [] })}
        className={cx(chipBase, none ? categoryOn : chipOff)}
      >
        All
      </button>
      {/* Until the categories arrive, pill-shaped placeholders hold their place so the row doesn't fill in late */}
      {!config && configFailed && (
        <button type="button" onClick={() => void refetchConfig()} className={cx(chipBase, chipOff)}>
          Couldn’t load categories. Try again
        </button>
      )}
      {!config &&
        !configFailed &&
        ['w-24', 'w-20', 'w-28'].map((width) => (
          <span
            key={width}
            aria-hidden
            data-chip-placeholder
            className={cx('h-11 shrink-0 animate-pulse rounded-full border border-border bg-surface', width)}
          />
        ))}
      {(config?.categories ?? []).map((c) => {
        const on = filters.categories.includes(c.id)
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(c.id)}
            className={cx(chipBase, on ? categoryOn : chipOff)}
          >
            {on && <Check aria-hidden className="size-4" strokeWidth={2.5} />}
            {c.name}
          </button>
        )
      })}
    </ChipRow>
  )
}

/**
 * Removable chips for what's applied. Below 1024px the category rail and mode toggles already show their own
 * state, so those chips only appear on desktop.
 */
export function ActiveChips({
  filters,
  config,
  onChange,
}: {
  filters: ListingFilters
  config?: RuntimeConfig
  onChange: (next: ListingFilters) => void
}) {
  const chips = activeChips(filters, config)
  if (chips.length === 0) return null
  const desktopOnly = (key: string) => key.startsWith('category-') || key.startsWith('mode-')
  const phoneCount = chips.filter((c) => !desktopOnly(c.key)).length

  return (
    <div className={cx('flex flex-wrap items-center gap-2', phoneCount === 0 && 'max-desktop:hidden')}>
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          aria-label={`Remove filter: ${chip.label}`}
          onClick={() => onChange(chip.remove())}
          className={cx(
            'group inline-flex h-8 max-w-full cursor-pointer items-center gap-1 rounded-full bg-cloud pr-1.5 pl-3 text-compact text-ink ring-1 ring-border transition-[box-shadow,background-color,transform] duration-120 ease-out outline-none focus-visible:ring-2 focus-visible:ring-focus active:scale-[0.97] pointer-fine:hover:bg-surface pointer-fine:hover:ring-action/60',
            // 32px chips keep a 44px hit area through their padding box on touch
            'relative after:absolute after:inset-x-0 after:-inset-y-1.5',
            desktopOnly(chip.key) && 'max-desktop:hidden',
          )}
        >
          <span className="truncate">{chip.label}</span>
          <X
            aria-hidden
            className="size-4 shrink-0 text-muted transition-[color,transform] duration-120 ease-out pointer-fine:group-hover:scale-110 pointer-fine:group-hover:text-ink"
          />
        </button>
      ))}
      <button
        type="button"
        onClick={() => onChange({ ...defaultFilters })}
        className="relative h-8 cursor-pointer rounded-control px-2 text-compact font-semibold text-action underline-offset-4 outline-none after:absolute after:inset-x-0 after:-inset-y-1.5 hover:underline focus-visible:ring-2 focus-visible:ring-focus"
      >
        Clear all
      </button>
    </div>
  )
}
