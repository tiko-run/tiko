import { beforeEach, expect, test } from 'vitest'
import { readRecentInputs, rememberInput } from '@/lib/recent-inputs'
import { setWorkspace } from '@/lib/workspace'

beforeEach(() => localStorage.clear())

test('keeps the last five distinct inputs, newest first', () => {
  for (const input of ['DEMO-1', 'DEMO-2', 'DEMO-3', 'DEMO-4', 'DEMO-5', 'DEMO-6'])
    rememberInput(input)
  expect(readRecentInputs()).toEqual(['DEMO-6', 'DEMO-5', 'DEMO-4', 'DEMO-3', 'DEMO-2'])
  rememberInput(' DEMO-3 ')
  expect(readRecentInputs()).toEqual(['DEMO-3', 'DEMO-6', 'DEMO-5', 'DEMO-4', 'DEMO-2'])
})

test('a broken value reads as an empty list', () => {
  localStorage.setItem('tiko.card.recent', '{oops')
  expect(readRecentInputs()).toEqual([])
  rememberInput('')
  expect(localStorage.getItem('tiko.card.recent')).toBe('{oops')
})

test('blank, repeated and odd entries are left out', () => {
  localStorage.setItem('tiko.card.recent', JSON.stringify([' DEMO-1', '', 'DEMO-1', 7]))
  expect(readRecentInputs()).toEqual(['DEMO-1'])
})

test('another tracker keeps its own list', () => {
  localStorage.clear()
  rememberInput('DEMO-1')
  rememberInput('team = ENG', 'linear')
  expect(readRecentInputs()).toEqual(['DEMO-1'])
  expect(readRecentInputs('linear')).toEqual(['team = ENG'])
})

test('each workspace keeps its own list, and the first one opened takes the old one', () => {
  localStorage.setItem('tiko.card.recent', JSON.stringify(['OLD-1']))
  localStorage.setItem('tiko.card.recent.linear', JSON.stringify(['team = ENG']))
  setWorkspace({ id: 'acme', person: 'u1', several: true })
  expect(readRecentInputs()).toEqual(['OLD-1'])
  expect(readRecentInputs('linear')).toEqual(['team = ENG'])
  rememberInput('ACME-1')
  setWorkspace({ id: 'birch', person: 'u1', several: true })
  expect(readRecentInputs()).toEqual([])
  expect(readRecentInputs('linear')).toEqual([])
  setWorkspace({ id: 'acme', person: 'u1', several: true })
  expect(readRecentInputs()).toEqual(['ACME-1', 'OLD-1'])
})
