import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Ways } from '@/api/auth'
import { SignIn } from '@/auth/SignIn'

const WAYS: Ways = {
  password: true,
  mail: true,
  services: [],
  sign_up: 'invite',
  terms_url: '',
  privacy_url: '',
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

const json = (status: number, body: unknown, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers })
const refused = (status: number, code: string, more = {}, headers = {}) =>
  json(status, { error: { code, message: 'No.', ...more } }, headers)

function show(
  replies: Record<string, () => Response>,
  mail = true,
  more: Partial<React.ComponentProps<typeof SignIn>> = {},
) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => replies[url]())
  vi.stubGlobal('fetch', fetchMock)
  const onSignedIn = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SignIn ways={{ ...WAYS, mail }} onSignedIn={onSignedIn} {...more} />
    </QueryClientProvider>,
  )
  return { fetchMock, onSignedIn }
}

const sent = () => json(200, { flow: 'f1', step: 'code', email: 'ada@example.com' })

async function toCode() {
  fireEvent.click(screen.getByRole('button', { name: 'Get a code by e-mail' }))
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: ' ada@example.com ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send the code' }))
  return screen.findByLabelText('Code')
}

test('a server without mail does not offer a code', () => {
  show({}, false)
  expect(screen.queryByRole('button', { name: 'Get a code by e-mail' })).toBeNull()
})

test('the sixth digit signs in, also of a code pasted with a space', async () => {
  const { fetchMock, onSignedIn } = show({
    '/api/auth/mail': sent,
    '/api/auth/mail/code': () => new Response(null, { status: 204 }),
  })
  const code = await toCode()
  expect(screen.getByText(/has an account here/)).toBeInTheDocument()
  fireEvent.change(code, { target: { value: '12345' } })
  expect(fetchMock).toHaveBeenCalledTimes(1)
  fireEvent.change(code, { target: { value: ' 123 456' } })
  await waitFor(() => expect(onSignedIn).toHaveBeenCalled())
  expect(JSON.parse(fetchMock.mock.calls[1][1]!.body as string)).toEqual({
    flow: 'f1',
    code: '123456',
  })
})

test('a wrong code says how many tries are left and clears the field', async () => {
  let left = 1
  show({
    '/api/auth/mail': sent,
    '/api/auth/mail/code': () => refused(401, 'wrong_code', { left: left-- }),
  })
  const code = await toCode()
  fireEvent.change(code, { target: { value: '000000' } })
  expect(await screen.findByText('This code is wrong. 1 try left.')).toBeInTheDocument()
  expect(code).toHaveValue('')
  fireEvent.change(code, { target: { value: '000000' } })
  expect(await screen.findByText(/no longer works. Ask for a new one/)).toBeInTheDocument()
})

test('another code is sent on request', async () => {
  const { fetchMock } = show({
    '/api/auth/mail': sent,
    '/api/auth/mail/again': () => new Response(null, { status: 204 }),
  })
  await toCode()
  fireEvent.click(screen.getByRole('button', { name: 'send it again' }))
  expect(await screen.findByText(/only the newest code works/)).toBeInTheDocument()
  // A second letter may get lost too.
  expect(screen.getByRole('button', { name: 'Send it again' })).toBeEnabled()
  expect(fetchMock.mock.calls[1][0]).toBe('/api/auth/mail/again')
})

test('too many letters say when to try again', async () => {
  show({ '/api/auth/mail': () => refused(429, 'too_many_attempts', {}, { 'retry-after': '7200' }) })
  fireEvent.click(screen.getByRole('button', { name: 'Get a code by e-mail' }))
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ada@example.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send the code' }))
  expect(await screen.findByText(/Try again in 2 h/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Use another way' }))
  expect(screen.getByLabelText('Username')).toBeInTheDocument()
})

const open: Ways = {
  ...WAYS,
  password: false,
  services: ['google'],
  sign_up: 'open',
  terms_url: 'https://example.com/terms',
  privacy_url: 'https://example.com/privacy',
}

test('without passwords the page offers services and e-mail, and somebody new gives a name', async () => {
  const { fetchMock, onSignedIn } = show(
    {
      '/api/auth/mail': sent,
      '/api/auth/mail/code': () =>
        json(200, { flow: 'f1', step: 'name', email: 'ada@example.com' }),
      '/api/auth/flow/f1/name': () => new Response(null, { status: 204 }),
    },
    true,
    { ways: open },
  )
  expect(screen.queryByLabelText('Password')).toBeNull()
  expect(screen.getByText('Sign in or start an account')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', open.terms_url)
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ada@example.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue with e-mail' }))
  fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '123456' } })
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: ' Ada ' } })
  expect(window.location.search).toBe('?flow=f1')
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(onSignedIn).toHaveBeenCalled())
  expect(JSON.parse(fetchMock.mock.calls.at(-1)![1]!.body as string)).toEqual({ name: 'Ada' })
  expect(window.location.search).toBe('')
})

test('an invite goes along with the address', async () => {
  const { fetchMock } = show({ '/api/auth/mail': sent }, true, { ways: open, invite: 'abc' })
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ada@example.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue with e-mail' }))
  await screen.findByLabelText('Code')
  expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual({
    email: 'ada@example.com',
    invite: 'abc',
  })
})

test('at another address of a server without passwords the page says where to sign in', () => {
  const ways = { ...open, mail: false, services: [], url: 'https://tiko.example.com' }
  show({}, true, { ways })
  expect(screen.getByRole('link', { name: ways.url })).toHaveAttribute('href', ways.url)
})
