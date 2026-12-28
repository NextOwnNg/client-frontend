import { MessageCircle, SearchX } from 'lucide-react'
import { Navigate, useSearchParams } from 'react-router'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import { useTransaction } from '@/features/transactions/api'

/**
 * `/messages` with nothing open. Conversations are keyed by their offer, so arriving with `?offer=` opens it at
 * once; with `?transaction=` (an older link from a deal), the deal says which offer it came from.
 */
export function MessagesIndex() {
  const [params] = useSearchParams()
  const offerId = params.get('offer')
  const transactionId = params.get('transaction')

  if (offerId) return <Navigate to={`/messages/${encodeURIComponent(offerId)}`} replace />
  if (transactionId) return <FromDeal transactionId={transactionId} />
  return (
    <div className="hidden desktop:block">
      <EmptyState
        icon={MessageCircle}
        title="Choose a conversation"
        body="Pick one on the left to read it and reply."
      />
    </div>
  )
}

function FromDeal({ transactionId }: { transactionId: string }) {
  const { data: tx, isError } = useTransaction(transactionId)
  if (tx) return <Navigate to={`/messages/${encodeURIComponent(tx.offerId)}`} replace />
  if (isError) {
    return (
      <EmptyState
        icon={SearchX}
        title="We couldn’t open that conversation"
        body="The deal may not exist, or it isn’t one of yours."
        action={<ButtonLink to="/messages">Go to your messages</ButtonLink>}
      />
    )
  }
  return <p className="py-12 text-center text-compact text-muted">Opening the conversation…</p>
}
