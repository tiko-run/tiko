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

test('a heading with teams but no name column says so', () => {
  expect(parsePeople('person,teams\nAnn,Web').error).toMatch(/"name"/)
  expect(parsePeople('').error).toBe('The table is empty.')
})

test('a table without a heading takes a name, then teams', () => {
  expect(parsePeople('Ann Lee,Payments;Core\nBob Kim,Web,Core\nCid').rows).toEqual([
    { name: 'Ann Lee', teams: ['Payments', 'Core'] },
    { name: 'Bob Kim', teams: ['Web', 'Core'] },
    { name: 'Cid', teams: [] },
  ])
  expect(parsePeople('Ann Lee\tPayments;Core').rows).toEqual([
    { name: 'Ann Lee', teams: ['Payments', 'Core'] },
  ])
  expect(parsePeople('Ann Lee\nBob Kim\tCore;Web').rows).toEqual([
    { name: 'Ann Lee', teams: [] },
    { name: 'Bob Kim', teams: ['Core', 'Web'] },
  ])
  expect(parsePeople('Ann Lee;Payments, Core').rows).toEqual([
    { name: 'Ann Lee', teams: ['Payments', 'Core'] },
  ])
})

test('a quote never closed is an error, not a swallowed row', () => {
  expect(parsePeople('name,teams\nAnn,"Core\nBob,Web')).toEqual({
    rows: [],
    error: 'A quote is never closed.',
  })
  expect(parsePeople('name,teams\nAnn,"Core\nWeb"\nBob,X').rows).toHaveLength(2)
})

test('a delimiter inside a quoted heading does not pick the split', () => {
  expect(parsePeople('"name","teams","note;optional"\nAnn,Core,ok').rows).toEqual([
    { name: 'Ann', teams: ['Core'] },
  ])
})

test('blank lines before the heading do not hide its delimiter', () => {
  expect(parsePeople('\n\nname\tteams\nAnn\tCore').rows).toEqual([{ name: 'Ann', teams: ['Core'] }])
})
