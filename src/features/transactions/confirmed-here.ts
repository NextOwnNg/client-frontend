import type { Transaction } from '@/types/api'

/**
 * The server doesn't yet say who has confirmed a deal (backend question 2), so a confirmation made on this device
 * is remembered here and shown as the member's own. Only a date per deal and side; nothing about the account.
 * The mock reports both confirmations, and whatever a response carries always wins.
 */
const KEY = 'nextown-confirmed-deals'

function read(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

const slot = (tx: Pick<Transaction, 'id' | 'viewerRole'>) => `${tx.id}:${tx.viewerRole}`

export function rememberConfirmed(tx: Pick<Transaction, 'id' | 'viewerRole'>, at = new Date().toISOString()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [slot(tx)]: at }))
  } catch {
    // Storage unavailable: the confirmation shows until the page is reloaded
  }
}

export function withOwnConfirmation<T extends Pick<Transaction, 'id' | 'viewerRole' | 'confirmations'>>(tx: T): T {
  if (tx.confirmations[tx.viewerRole]) return tx
  const at = read()[slot(tx)]
  return at ? { ...tx, confirmations: { ...tx.confirmations, [tx.viewerRole]: at } } : tx
}
