import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiWakingNotice } from '@/components/layout/ShellParts'
import { useApiStatus } from '@/stores/api-status'

afterEach(() => useApiStatus.getState().setWaking(false))

describe('ApiWakingNotice', () => {
  it('says the app is connecting only while a read is waiting on a waking server', () => {
    render(<ApiWakingNotice />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    act(() => useApiStatus.getState().setWaking(true))
    expect(screen.getByRole('status')).toHaveTextContent('Connecting to NextOwn… this can take a few seconds.')

    act(() => useApiStatus.getState().setWaking(false))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
