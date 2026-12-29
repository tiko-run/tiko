import { expect, test } from 'vitest'
import type { Task } from '@/api/tasks'
import { isOff, shownCount, switchProject, switchTracker, trackersOf } from '@/calendar/groups'

const task = (source: string, key: string) => ({ source, key, type_name: 'Private list' }) as Task
const tasks = [
  task('jira', 'DEV-1'),
  task('jira', 'DEV-2'),
  task('jira', 'OPS-1'),
  task('github', 'acme/web-app#12'),
  task('linear', 'acme/ENG-3'),
  task('caldav', 'uid-1'),
]
const trackers = trackersOf(tasks)
const jira = trackers.find((t) => t.source === 'jira')!

test('projects come from the keys; a CalDAV list is not named', () => {
  expect(trackers.map((t) => [t.source, ...t.projects.map((p) => `${p.name} ${p.count}`)])).toEqual(
    [['caldav'], ['github', 'acme/web-app 1'], ['jira', 'DEV 2', 'OPS 1'], ['linear', 'ENG 1']],
  )
  expect(JSON.stringify(trackers)).not.toContain('Private list')
  expect(shownCount(trackers, [])).toEqual({ shown: 5, all: 5 })
})

test('a tracker switched off hides its projects, and one comes back alone', () => {
  const off = switchTracker(jira, ['jira:DEV', 'caldav'], false)
  expect(off).toEqual(['caldav', 'jira'])
  expect(tasks.filter((t) => !isOff(t, off)).map((t) => t.source)).toEqual(['github', 'linear'])
  expect(shownCount(trackers, off)).toEqual({ shown: 2, all: 5 })

  const one = switchProject(jira, 'jira:OPS', off, true)
  expect(one).toEqual(['caldav', 'jira:DEV'])
  expect(switchTracker(jira, one, true)).toEqual(['caldav'])
})
