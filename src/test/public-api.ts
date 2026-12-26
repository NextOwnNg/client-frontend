import { apiClient } from '@/lib/api/client'

/** A public read (listings, people) on the live contract: the `data` inside `{ success, data, request_id }`. */
export async function publicGet<T>(path: string): Promise<T> {
  const { data } = await apiClient.get<{ data: T }>(path)
  return data.data
}
