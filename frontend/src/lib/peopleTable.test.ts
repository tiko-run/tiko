import { expect, test } from 'vitest'
import { parsePeople } from '@/lib/peopleTable'

test('a CSV file with quotes and teams split by semicolons', () => {
  const text = 'Name,Teams\r\n"Lee, Ann",Payments; Core\nBob Stone,\n\n,Nobody\n'
  expect(parsePeople(text)).toEqual({
    rows: [
      { name: 'Lee, Ann', teams: ['Payments', 'Core'] },
      { name: 'Bob Stone', teams: [] },
    ],
  })
})

test('a table pasted from a spreadsheet is split by tabs', () => {
  expect(parsePeople('name\tteams\nAnn Lee\tPayments;Payments').rows).toEqual([
    { name: 'Ann Lee', teams: ['Payments'] },
  ])
})

test('a file split by semicolons takes teams split by commas', () => {
  expect(parsePeople('﻿name;teams\nAnn;Web, Core').rows).toEqual([
    { name: 'Ann', teams: ['Web', 'Core'] },
  ])
})

test('without a name column the table says so', () => {
  expect(parsePeople('person,team\nAnn,Web').error).toMatch(/"name"/)
  expect(parsePeople('').error).toBe('The table is empty.')
})
