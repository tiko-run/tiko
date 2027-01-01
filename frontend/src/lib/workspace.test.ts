import { expect, test } from 'vitest'
import kinds from '@/lib/workspace.fixtures.json'
import { parseBoardLink } from '@/lib/board-links'
import { apiPath, homePath, seenHere, setWorkspace } from '@/lib/workspace'

const open = (several = false) => setWorkspace({ id: 'w1', person: 'u1', several })

test('requests name the workspace on just the routes that work in one', () => {
  open()
  const wrong = Object.entries(kinds).filter(([route, kind]) => {
    const [method, path] = route.split(' ')
    const named = path.replace('/api/', '/api/w/w1/')
    return apiPath(path, method) !== (kind === 'workspace' ? named : path)
  })
  expect(wrong).toEqual([])
  expect(apiPath('/api/me/reminders?limit=5')).toBe('/api/w/w1/me/reminders?limit=5')
})

const files = Object.entries(
  import.meta.glob<string>(['../**/*.ts', '../**/*.tsx'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
).filter(([file]) => !/\.test\.tsx?$/.test(file) && !file.endsWith('/workspace.ts'))

test('no address goes around apiPath', () => {
  open()
  const found = files.flatMap(([file, text]) =>
    [...text.matchAll(/(['`])(\/api\/[^'`]*)\1/g)]
      .filter(
        ([, , path]) =>
          apiPath(path.replace(/\$\{[^}]*\}/g, 'x')) !== path.replace(/\$\{[^}]*\}/g, 'x'),
      )
      // fetchJson adds it itself; anything else, such as a picture, has to say so.
      .filter(({ index }) => !/(fetchJson|apiPath)\(\s*$/.test(text.slice(0, index)))
      .map(([, , path]) => `${file}: ${path}`),
  )
  // An invite read or used by its link needs no workspace, which its address alone does not say.
  expect(found).toEqual([])
  expect(files.length).toBeGreaterThan(100)
  const raw = files.filter(
    ([file, text]) => /\bfetch\(/.test(text) && !file.endsWith('api/client.ts'),
  )
  expect(raw.map(([file]) => file)).toEqual(['../board/UpdateProgress.tsx'])
})

test('one workspace keeps the plain address of Home', () => {
  expect(homePath()).toBe('/')
  open()
  expect(homePath()).toBe('/')
  open(true)
  expect(homePath()).toBe('/w/w1')
})

test('a board link with a workspace in it is a link to the board', () => {
  const { origin } = window.location
  expect(parseBoardLink(`${origin}/w/w2?board=b1`)).toEqual({
    board: 'b1',
    element: undefined,
    href: `${origin}/?board=b1`,
  })
  expect(parseBoardLink(`${origin}/w/w2`)).toBeNull()
})

test('the role is the one in the open workspace, and none once it is left', () => {
  const me = {
    id: 'u1',
    username: 'mira',
    name: 'Mira',
    role: null,
    server_admin: false,
    workspace: null,
    workspaces: [
      { id: 'w1', name: 'Acme', role: 'admin' as const },
      { id: 'w2', name: 'Birch', role: 'member' as const },
    ],
  }
  open(true)
  expect(seenHere(me)).toMatchObject({ role: 'admin', workspace: { id: 'w1', name: 'Acme' } })
  expect(seenHere({ ...me, workspaces: me.workspaces.slice(1) })).toMatchObject({
    role: null,
    workspace: null,
  })
})
