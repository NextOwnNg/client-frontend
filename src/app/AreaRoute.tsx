import { Outlet } from 'react-router'
import { isAreaVisible, type Area } from '@/lib/features'
import { NotFoundPage } from '@/pages/NotFoundPage'

/**
 * Wraps the routes of an area that may be hidden in production (src/lib/features.ts): a mock area marked
 * hidden shows the not-found page there, so mock data never reaches real members. Everywhere else it's a
 * pass-through.
 */
export function AreaRoute({ area }: { area: Area }) {
  return isAreaVisible(area) ? <Outlet /> : <NotFoundPage />
}
