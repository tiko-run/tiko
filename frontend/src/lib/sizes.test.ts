import { expect, test } from 'vitest'
import { shownSize } from '@/lib/sizes'
import cases from '@/lib/sizes.fixtures.json'

test.each(cases as [number, string][])(
  '%i bytes read as %s, as the server says',
  (bytes, shown) => {
    expect(shownSize(bytes)).toBe(shown)
  },
)
