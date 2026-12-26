import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ActionButton } from '@/components/ui/ActionButton'
import { PlainButton } from '@/components/ui/Button'
import { ConfirmModal } from '@/components/ui/ConfirmModal'

describe('ActionButton', () => {
  it('shows its label while idle', () => {
    render(<ActionButton pendingLabel="Saving…">Save changes</ActionButton>)

    const button = screen.getByRole('button', { name: 'Save changes' })
    expect(button.querySelector('[data-slot="spinner"]')).toBeNull()
  })

  it('while pending, shows a spinner and says what is happening, and ignores presses', async () => {
    const onPress = vi.fn()
    render(
      <ActionButton isPending pendingLabel="Saving…" onPress={onPress}>
        Save changes
      </ActionButton>,
    )

    const button = screen.getByRole('button', { name: 'Saving…' })
    expect(button.querySelector('[data-slot="spinner"]')).not.toBeNull()
    expect(screen.queryByText('Save changes')).not.toBeInTheDocument()
    await userEvent.click(button)
    expect(onPress).not.toHaveBeenCalled()
  })
})

describe('PlainButton', () => {
  it('while pending, shows a spinner and says what is happening, and ignores clicks', async () => {
    const onClick = vi.fn()
    render(
      <PlainButton pending pendingLabel="Marking…" onClick={onClick}>
        Mark all as read
      </PlainButton>,
    )

    const button = screen.getByRole('button', { name: 'Marking…' })
    expect(button).toHaveAttribute('data-pending', 'true')
    expect(button.querySelector('[data-slot="spinner"]')).not.toBeNull()
    await userEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('ConfirmModal', () => {
  it('shows a spinner and the pending label while confirming', async () => {
    let finish = () => {}
    const onConfirm = () => new Promise<void>((resolve) => (finish = resolve))
    render(
      <ConfirmModal
        open
        onOpenChange={() => {}}
        title="Close listing?"
        body="Buyers won’t see it."
        confirmLabel="Close listing"
        pendingLabel="Closing…"
        onConfirm={onConfirm}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Close listing' }))

    const button = await screen.findByRole('button', { name: 'Closing…' })
    expect(button.querySelector('[data-slot="spinner"]')).not.toBeNull()
    finish()
  })
})
