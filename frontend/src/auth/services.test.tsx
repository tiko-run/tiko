import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Ways } from '@/api/auth'
import { SignIn } from '@/auth/SignIn'
import { comeBack, leaveFor } from '@/lib/came-back'
import { ServiceRow } from '@/settings/sections/ServiceRow'

const assign = vi.fn()
beforeEach(() => {
  sessionStorage.clear()
  assign.mockClear()
  // jsdom does not navigate. The target is empty: a proxy may not hide a fixed property of its own.
  const real = window.location
  const fake = new Proxy({} as Location, {
    get: (_, key) => (key === 'assign' ? assign : Reflect.get(real, key)),
  })
  vi.stubGlobal('location', fake)
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const address = () => window.location.pathname + window.location.search

function show(node: React.ReactNode, replies: Record<string, () => Response>) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => replies[url]())
  vi.stubGlobal('fetch', fetchMock)
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>)
  return fetchMock
}
const ways: Ways = {
  password: true,
  mail: true,
  services: ['google', 'apple', 'future'],
  sign_up: 'invite',
  terms_url: '',
  privacy_url: '',
}

test('the way back leads to where the person left from, with what the server said', () => {
  window.history.replaceState(null, '', '/?invite=abc&flow=old')
  leaveFor('https://accounts.example.com')
  window.history.replaceState(null, '', '/?flow=new')
  comeBack()
  expect(address()).toBe('/?invite=abc&flow=new')
  // Once only.
  window.history.replaceState(null, '', '/')
  comeBack()
  expect(address()).toBe('/')
})

test.each(['/?board=b2', '/p/token'])('another address opened meanwhile wins: %s', (other) => {
  window.history.replaceState(null, '', '/?board=b1')
  leaveFor('https://accounts.example.com')
  window.history.replaceState(null, '', other)
  comeBack()
  expect(address()).toBe(other)
})

test('an address of another site is never gone to', () => {
  sessionStorage.setItem('tiko.leftFrom', '//evil.example.com/x')
  comeBack()
  expect(window.location.host).toBe('localhost:3000')
  expect(address()).toBe('/')
})

test('a button leads to its service; one this page does not know is not shown', async () => {
  show(<SignIn ways={ways} onSignedIn={vi.fn()} />, {
    '/api/auth/services/google/start': () => json(200, { url: 'https://accounts.example.com/x' }),
  })
  expect(screen.getAllByRole('button', { name: /Continue with/ })).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.example.com/x'))
})

test('a refusal is said once, in words', () => {
  window.history.replaceState(null, '', '/?sign_in_error=cancelled&service=apple')
  show(<SignIn ways={ways} onSignedIn={vi.fn()} />, {})
  expect(screen.getByRole('alert')).toHaveTextContent('Apple was cancelled')
  expect(address()).toBe('/')
})

test('a word of the address that is no reason of ours is still said in words', () => {
  window.history.replaceState(null, '', '/?sign_in_error=__proto__&service=google')
  show(<SignIn ways={ways} onSignedIn={vi.fn()} />, {})
  expect(screen.getByRole('alert')).toHaveTextContent('Google did not answer as it should')
})

test('a service the server no longer offers can be removed, and not added', async () => {
  const services = [{ name: 'google', email: null, added_at: '2027-01-02T10:00:00Z' }]
  const mine = () => json(200, { email: null, has_password: true, services })
  show(
    <>
      <ServiceRow name="google" offered={false} />
      <ServiceRow name="apple" offered={false} />
    </>,
    { '/api/me/sign-in': mine },
  )
  expect(await screen.findByRole('button', { name: 'Remove Google' })).toBeEnabled()
  expect(screen.queryByText('Apple')).toBeNull()
})

test('the step with the code outlives a reload and leaves the address when it is over', async () => {
  window.history.replaceState(null, '', '/?flow=f1')
  const onSignedIn = vi.fn()
  show(<SignIn ways={ways} onSignedIn={onSignedIn} />, {
    '/api/auth/flow/f1': () =>
      json(200, { flow: 'f1', step: 'code', email: 'ada@example.com', service: 'google' }),
    '/api/auth/mail/code': () => new Response(null, { status: 204 }),
  })
  const code = await screen.findByLabelText('Code')
  expect(screen.getByText(/already has an account here/)).toHaveTextContent('add Google to it')
  expect(address()).toBe('/?flow=f1')
  fireEvent.change(code, { target: { value: '123456' } })
  await waitFor(() => expect(onSignedIn).toHaveBeenCalled())
  expect(address()).toBe('/')
})

test('removing a service asks to confirm it is you first', async () => {
  let fresh = false
  const fetchMock = show(<ServiceRow name="google" />, {
    '/api/me/sign-in': () =>
      json(200, {
        email: null,
        has_password: true,
        services: [{ name: 'google', email: 'ada@example.com', added_at: '2027-01-02T10:00:00Z' }],
      }),
    '/api/me/sign-in/services/google': () =>
      fresh
        ? new Response(null, { status: 204 })
        : json(403, { error: { code: 'confirm_sign_in', message: 'Confirm it is you first.' } }),
    '/api/me/sign-in/confirm': () => {
      fresh = true
      return new Response(null, { status: 204 })
    },
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Google' }))
  fireEvent.change(await screen.findByLabelText('Confirm it is you'), { target: { value: 'pw' } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  await waitFor(() =>
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(2),
  )
  await waitFor(() => expect(screen.queryByLabelText('Confirm it is you')).toBeNull())
})
