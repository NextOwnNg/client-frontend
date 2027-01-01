import type { ReactNode } from 'react'
import { ChoiceRowsSkeleton } from '@/components/ui/Skeletons'
import { InlineRetry } from '@/components/ui/States'
import { useRuntimeConfig } from '@/features/config/api'
import type { RuntimeConfig } from '@/types/api'

/**
 * A part of a form built from the pilot settings (areas, categories): placeholder rows while they load, a retry
 * in place if they fail, and the real choices once they're here.
 */
export function WhenConfig({
  loadingLabel,
  errorMessage,
  children,
}: {
  loadingLabel: string
  errorMessage: string
  children: (config: RuntimeConfig) => ReactNode
}) {
  const { data: config, isError, refetch } = useRuntimeConfig()
  if (config) return children(config)
  if (isError) return <InlineRetry message={errorMessage} onRetry={() => void refetch()} />
  return <ChoiceRowsSkeleton label={loadingLabel} />
}
