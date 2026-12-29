import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type { NotificationPreferencesResponseDto } from '@/lib/api/generated/types.gen'
import type { NotificationPreference, NotificationType } from '@/types/api'

/** Member data: under `notifications`, so signing out removes it with the rest. */
export const preferencesKey = ['notifications', 'preferences'] as const

type Envelope = { data: NotificationPreferencesResponseDto }

export const fetchPreferences = (signal?: AbortSignal): Promise<NotificationPreference[]> =>
  apiClient.get<Envelope>('/notifications/preferences', { signal }).then((r) => unwrap(r).preferences)

/** The server takes the whole list and answers with what it kept. */
export const savePreferences = (preferences: NotificationPreference[]): Promise<NotificationPreference[]> =>
  apiClient.patch<Envelope>('/notifications/preferences', { preferences }).then((r) => unwrap(r).preferences)

export type PreferenceChange = { type: NotificationType; channel: 'inApp' | 'email'; on: boolean }

export const withChange = (list: NotificationPreference[], { type, channel, on }: PreferenceChange) =>
  list.map((p) => (p.type === type ? { ...p, [channel]: on } : p))

export function useNotificationPreferences() {
  return useQuery({ queryKey: preferencesKey, queryFn: ({ signal }) => fetchPreferences(signal) })
}

/** Changes at once, then confirms with the server; a refusal puts the switch back. */
export function useUpdateNotificationPreference() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (change: PreferenceChange) =>
      savePreferences(withChange(queryClient.getQueryData<NotificationPreference[]>(preferencesKey) ?? [], change)),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: preferencesKey })
      const before = queryClient.getQueryData<NotificationPreference[]>(preferencesKey)
      if (before) queryClient.setQueryData(preferencesKey, withChange(before, change))
      return { before }
    },
    onError: (_error, _change, context) => queryClient.setQueryData(preferencesKey, context?.before),
    onSuccess: (saved) => queryClient.setQueryData(preferencesKey, saved),
  })
}
