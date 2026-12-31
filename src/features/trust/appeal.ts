import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toAppeal } from '@/features/trust/appeal-dto'
import { apiClient } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type { AuthControllerCreateAppealResponse, AuthControllerGetAppealResponse } from '@/lib/api/generated/types.gen'
import type { Appeal } from '@/types/api'

/**
 * Ruling R7-5 on the live API: a restricted member's request to lift the restriction. Kept apart from the rest of
 * the trust module because the restricted banner, shown on every page, reads it.
 */
export const appealKey = ['me', 'appeal'] as const

/** The member's latest appeal, or null. Fetched only when asked for (`enabled`): it matters only while restricted. */
export function useMyAppeal(enabled = true) {
  return useQuery({
    queryKey: appealKey,
    queryFn: ({ signal }) =>
      apiClient.get<AuthControllerGetAppealResponse>('/me/appeal', { signal }).then((r) => toAppeal(unwrap(r))),
    enabled,
  })
}

/** An appeal still open: received or in review. */
export const openAppeal = (appeal: Appeal | null | undefined) => (appeal && appeal.status !== 'DECIDED' ? appeal : null)

export function useSendAppeal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (statement: string) =>
      apiClient.post<AuthControllerCreateAppealResponse>('/me/appeal', { statement }).then((r) => toAppeal(unwrap(r))),
    // Shown at once; the reread confirms it, and finds an appeal made elsewhere after a refusal
    onSuccess: (appeal) => queryClient.setQueryData(appealKey, appeal),
    onSettled: () => queryClient.invalidateQueries({ queryKey: appealKey }),
  })
}
