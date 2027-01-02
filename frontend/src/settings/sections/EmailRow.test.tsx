import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { EmailRow } from '@/settings/sections/EmailRow'

afterEach(() => void vi.unstubAllGlobals())

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

test('a change asks to confirm it is you, then for the code of the new address', async () => {
  let email: string | null = 'old@example.com'
  let fresh = false
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      if (url === '/api/me/sign-in') return json(200, { email, has_password: true, services: [] })
      if (url === '/api/me/sign-in/confirm') {
        fresh = true
        return new Response(null, { status: 204 })
      }
      if (url === '/api/me/sign-in/email')
        return fresh
          ? json(200, { flow: 'f', step: 'code', email: 'new@example.com' })
          : json(403, { error: { code: 'confirm_sign_in', message: 'Confirm it is you first.' } })
      email = 'new@example.com'
      return new Response(null, { status: 204 })
    }),
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EmailRow />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Change E-mail' }))
  fireEvent.change(screen.getByLabelText('New address'), { target: { value: 'new@example.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send the code' }))
  fireEvent.change(await screen.findByLabelText('Confirm it is you'), { target: { value: 'pw' } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  // The address typed before is not asked for again.
  fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '123456' } })
  await waitFor(() => expect(screen.queryByLabelText('Code')).toBeNull())
  expect(await screen.findByText('new@example.com')).toBeInTheDocument()
  expect(calls).toContain('/api/auth/mail/code')
})
