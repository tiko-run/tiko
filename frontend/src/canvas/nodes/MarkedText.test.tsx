import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { misleads } from '@/canvas/nodes/LinkedText'
import { MarkedText } from '@/canvas/nodes/MarkedText'
import { parseMarks } from '@/lib/marks'

const show = (markdown: string) => render(<MarkedText lines={parseMarks(markdown)} />).container

test('looks, a link on words and both kinds of list', () => {
  const box = show('**Now** see [the *plan*](https://a.dev/p)\n- one\n- two\n3. third')
  expect(box.querySelector('.font-bold')!.textContent).toBe('Now')
  const link = screen.getByRole('link')
  expect([link.textContent, link.getAttribute('href'), link.title]).toEqual([
    'the plan',
    'https://a.dev/p',
    'https://a.dev/p',
  ])
  expect([...box.querySelectorAll('ul li')].map((li) => li.textContent)).toEqual(['one', 'two'])
  expect(box.querySelector<HTMLLIElement>('ol li')!.value).toBe(3)
})

test('a bare address among looks is a short link still', () => {
  show('*see* https://docs.tiko.run/guides/en/working-together/live')
  expect(screen.getByRole('link').textContent).toBe('docs.tiko.run/…/live')
})

test('words that name another site give way to the real address', () => {
  const words = (markdown: string) => {
    const box = show(markdown)
    return box.querySelector('a')!.textContent
  }
  expect(words('[bank.com](https://evil.dev/login)')).toBe('evil.dev/login')
  expect(words('[https://bank.com/in](https://evil.dev)')).toBe('evil.dev')
  expect(words('[www.a.dev/x](https://a.dev/x)')).toBe('www.a.dev/x')
  for (const fine of [
    'v2.0 notes',
    'contract.docx',
    'main.py',
    'Node.js',
    'ASP.NET',
    'a.dev',
    'the plan',
  ])
    expect(misleads(fine, 'https://docs.a.dev/x')).toBe(false)
  expect(misleads('пример.рф', 'https://xn--e1afmkfd.xn--p1ai/')).toBe(false)
  expect(misleads('ann@a.dev', 'mailto:ann@a.dev')).toBe(false)
  for (const trick of [
    'bank.com.',
    'bank.net',
    '(bank.com)',
    'bank.com →',
    'bank\u200b.com',
    'Open https://bank.com/login',
    'https://10.0.0.1/admin',
    'help@bank.com',
  ])
    expect(misleads(trick, 'https://evil.dev')).toBe(true)
})

test('an address that cannot be opened leaves its words, and the board stands', () => {
  for (const broken of ['https://[', 'http://%']) {
    const box = show(`[bank.com](${broken})`)
    expect(box.textContent).toBe('bank.com')
    expect(box.querySelector('a')).toBeNull()
  }
})

test('what is not a page or mail never becomes a link', () => {
  const box = show('[x](javascript:alert(1)) <b>y</b>')
  expect(box.querySelector('a, b')).toBeNull()
  expect(box.textContent).toBe('[x](javascript:alert(1)) <b>y</b>')
})
