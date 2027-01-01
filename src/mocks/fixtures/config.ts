import type { Area, Category, RuntimeConfig } from '@/types/api'

/**
 * MOCK categories (decision R-4): placeholders until the pilot categories are confirmed.
 * Swap this file for the confirmed list; components read categories from /config only.
 */
export const categories: Category[] = [
  {
    id: 'phones',
    name: 'Phones',
    fields: [
      {
        id: 'storage',
        label: 'Storage',
        type: 'select',
        options: ['64GB', '128GB', '256GB', '512GB'],
        allowUnknown: true,
      },
      { id: 'battery', label: 'Battery health', type: 'percent', allowUnknown: true },
      { id: 'accessories', label: 'Included accessories', type: 'text' },
    ],
  },
  {
    id: 'laptops',
    name: 'Laptops & tablets',
    fields: [
      {
        id: 'storage',
        label: 'Storage',
        type: 'select',
        options: ['128GB', '256GB', '512GB', '1TB'],
        allowUnknown: true,
      },
      { id: 'ram', label: 'Memory (RAM)', type: 'select', options: ['4GB', '8GB', '16GB', '32GB'], allowUnknown: true },
      { id: 'battery', label: 'Battery health', type: 'percent', allowUnknown: true },
    ],
  },
  {
    id: 'gaming',
    name: 'Gaming',
    fields: [
      { id: 'controllers', label: 'Controllers included', type: 'select', options: ['0', '1', '2', '3+'] },
      { id: 'accessories', label: 'Included games and accessories', type: 'text' },
    ],
  },
  {
    id: 'home',
    name: 'Home & appliances',
    fields: [{ id: 'power', label: 'Power and plug type', type: 'text', allowUnknown: true }],
  },
]

/** The pilot cities, each with one area, as staging has them: Aba, Umuahia and Port Harcourt. */
export const areas: Area[] = [
  { id: 'aba-central', name: 'Central Aba', cityId: 'aba' },
  { id: 'umuahia-central', name: 'Central Umuahia', cityId: 'umuahia' },
  { id: 'port-harcourt-central', name: 'Central Port Harcourt', cityId: 'port-harcourt' },
]

export const runtimeConfig: RuntimeConfig = {
  cities: [
    { id: 'aba', name: 'Aba' },
    { id: 'umuahia', name: 'Umuahia' },
    { id: 'port-harcourt', name: 'Port Harcourt' },
  ],
  areas,
  categories,
  offerLifetimeHours: 72,
  quickSellOptionsHours: [24, 48, 72, 168],
  // FICTIONAL prices for the PM to set: 3, 7 and 14 days
  promotionPackages: [
    { id: 'p3', days: 3, priceKobo: 150_000 },
    { id: 'p7', days: 7, priceKobo: 300_000 },
    { id: 'p14', days: 14, priceKobo: 500_000 },
  ],
  reservationDays: 7,
  photoLimits: { min: 1, max: 8 },
}
