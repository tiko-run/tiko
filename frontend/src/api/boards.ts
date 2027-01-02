import { z } from 'zod'
import { fetchJson } from '@/api/client'
import { taskSchema } from '@/api/tasks'

export const boardRoleSchema = z.enum(['owner', 'editor', 'viewer'])
export type BoardRole = z.infer<typeof boardRoleSchema>
const shareRoleSchema = z.enum(['editor', 'viewer'])
export type ShareRole = z.infer<typeof shareRoleSchema>

const summarySchema = z.object({
  id: z.string(),
  name: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  my_role: boardRoleSchema,
  owner: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** Anyone with the board's public link can view it. */
  public: z.boolean(),
  /** The board version its preview follows; absent or null for a board with nothing on it. */
  preview: z.number().int().nullish(),
  /** The person's own star and folder. */
  starred: z.boolean().optional(),
  folder_id: z.string().nullish(),
})

/** The server-drawn picture of a board; the version in the address skips the image cache. */
export const previewUrl = (
  board: { id: string; preview?: number | null },
  theme: 'light' | 'dark',
) => `/api/boards/${encodeURIComponent(board.id)}/preview?v=${board.preview}&theme=${theme}`

export type BoardSummary = z.infer<typeof summarySchema>

/** Whether the role lets the person change the board's content and name. */
export const canEdit = (role: BoardRole) => role !== 'viewer'

const xy = z.object({ x: z.number(), y: z.number() })

// The doc mirrors xyflow's node and edge shapes; the backend validates the details.
const docNodeSchema = z.object({
  id: z.string(),
  type: z.enum([
    'task_card',
    'frame',
    'sticky',
    'shape',
    'text',
    'code',
    'image',
    'module',
    'anchor',
    'timer',
  ]),
  position: xy,
  width: z.number().optional(),
  height: z.number().optional(),
  parentId: z.string().optional(),
  data: z.record(z.string(), z.unknown()),
})

/** Words on an arrow, as the board keeps them (spec 051). */
export const edgeLabelSchema = z.object({
  text: z.string(),
  at: z.number().min(0).max(1).optional(),
  color: z.enum(['surface', 'yellow', 'orange', 'pink', 'violet', 'blue', 'green']).optional(),
  size: z.enum(['small', 'medium', 'large']).optional(),
})

const docEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  sourceHandle: z.string().optional(),
  targetHandle: z.string().optional(),
  data: z.object({ label: edgeLabelSchema.optional() }).optional(),
})

export const docSchema = z.object({
  nodes: z.array(docNodeSchema),
  edges: z.array(docEdgeSchema),
  viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number() }),
})

export type BoardDoc = z.infer<typeof docSchema>
export type DocNode = z.infer<typeof docNodeSchema>

// The canvas has no use for when the board was made; a public board does not say it.
const boardSchema = summarySchema.omit({ created_at: true }).extend({
  version: z.number(),
  doc: docSchema,
  // By ref, `source:key`.
  tasks: z.record(z.string(), taskSchema),
  // The tracker of a card that names none.
  default_source: z.string(),
})

export type Board = z.infer<typeof boardSchema>

const listSchema = z.object({ boards: z.array(summarySchema), all: z.array(summarySchema) })
export type BoardList = z.infer<typeof listSchema>

/** The person's boards, and for admins every other board in `all`. */
export function listBoards() {
  return fetchJson('/api/boards', listSchema)
}

const memberSchema = z.object({
  user: z.object({ id: z.string(), username: z.string(), name: z.string() }),
  role: boardRoleSchema,
})
export type Member = z.infer<typeof memberSchema>

export function listMembers(boardId: string) {
  return fetchJson(
    `/api/boards/${boardId}/members`,
    z.object({
      members: z.array(memberSchema),
      everyone_role: shareRoleSchema.nullable(),
      public: z.boolean(),
      // Only the owner gets the link itself.
      public_token: z.string().nullable(),
    }),
  )
}

/** Names of the workspace's people, for saying who reacted. */
export function listBoardPeople(boardId: string) {
  return fetchJson(
    `/api/boards/${boardId}/people`,
    z.object({ people: z.array(z.object({ id: z.string(), name: z.string() })) }),
  ).then((body) => body.people)
}

/** Turns the board's public link on or off; a link turned off never works again. */
export function setPublicLink(boardId: string, isPublic: boolean) {
  return fetchJson(
    `/api/boards/${boardId}/public`,
    z.object({ public: z.boolean(), public_token: z.string().nullable() }),
    { method: 'PUT', body: JSON.stringify({ public: isPublic }) },
  )
}

export const publicUrl = (token: string) => `${window.location.origin}/p/${token}`

export function shareBoard(boardId: string, userId: string, role: ShareRole) {
  return fetchJson(`/api/boards/${boardId}/members/${userId}`, memberSchema, {
    method: 'PUT',
    body: JSON.stringify({ role }),
  })
}

export function unshareBoard(boardId: string, userId: string) {
  return fetchJson(`/api/boards/${boardId}/members/${userId}`, z.null(), { method: 'DELETE' })
}

export function shareWithEveryone(boardId: string, role: ShareRole | null) {
  return fetchJson(`/api/boards/${boardId}/everyone`, z.null(), {
    method: 'PUT',
    body: JSON.stringify({ role }),
  })
}

export function transferBoard(boardId: string, userId: string) {
  return fetchJson(`/api/boards/${boardId}/transfer`, z.null(), {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  })
}

const directorySchema = z.object({
  people: z.array(z.object({ id: z.string(), username: z.string(), name: z.string() })),
})

/** People of the workspace who are not on the board yet. */
export function findPeople(query: string, boardId: string) {
  const params = new URLSearchParams({ q: query, board: boardId })
  return fetchJson(`/api/people/directory?${params}`, directorySchema)
}

/** People of the workspace by name, at most 20 of them. */
export function findColleagues(query: string) {
  return fetchJson(`/api/people/directory?${new URLSearchParams({ q: query })}`, directorySchema)
}

export function createBoard(name: string) {
  return fetchJson('/api/boards', summarySchema, {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
}

/** A copy of the board's content, owned by the person, with no members or public link. */
export function duplicateBoard(id: string) {
  return fetchJson(`/api/boards/${id}/duplicate`, summarySchema, { method: 'POST' })
}

export function renameBoard(id: string, name: string) {
  return fetchJson(`/api/boards/${id}`, summarySchema, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  })
}

export function deleteBoard(id: string) {
  return fetchJson(`/api/boards/${id}`, z.null(), { method: 'DELETE' })
}

export function starBoard(id: string, starred: boolean) {
  return fetchJson(`/api/boards/${id}/star`, z.null(), { method: starred ? 'PUT' : 'DELETE' })
}

/** Moves the board into one of the person's folders, or out of any with null. */
export function placeBoard(id: string, folderId: string | null) {
  return fetchJson(`/api/boards/${id}/folder`, z.null(), {
    method: 'PUT',
    body: JSON.stringify({ folder_id: folderId }),
  })
}

export function getBoard(id: string) {
  return fetchJson(`/api/boards/${id}`, boardSchema)
}

const sourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  state: z.enum(['ok', 'error']),
  synced_at: z.string().nullable(),
  error: z
    .object({ code: z.string(), message: z.string(), retry_after: z.number().nullable() })
    .nullable(),
  // What to know about this tracker's sync while it works, such as a slower pace.
  note: z.string().nullish(),
})

export type SyncSource = z.infer<typeof sourceSchema>

export const refreshSchema = z.object({
  tasks: z.record(z.string(), taskSchema),
  fetched_at: z.string(),
  sources: z.array(sourceSchema),
})

export function refreshBoard(id: string) {
  return fetchJson(`/api/boards/${id}/refresh`, refreshSchema, { method: 'POST' })
}

/** The board as a `.tiko` file, for another tiko instance. */
export const exportUrl = (id: string) => `/api/boards/${encodeURIComponent(id)}/export`

const importSchema = z.object({
  board: summarySchema,
  /** Elements by kind: cards, stickies, pictures, arrows… */
  moved: z.record(z.string(), z.number()),
  notes: z.array(
    z.object({
      kind: z.enum([
        'planning_off',
        'planning_missing',
        'planning_added',
        'planning_full',
        'picture',
      ]),
      text: z.string(),
    }),
  ),
})
export type ImportResult = z.infer<typeof importSchema>

/** Makes a new board from a `.tiko` file. */
export function importBoard(file: File) {
  return fetchJson('/api/boards/import', importSchema, {
    method: 'POST',
    body: file,
    headers: { 'content-type': 'application/zip' },
  })
}

/** Saves the board's `.tiko` file; the server names it after the board. */
export function downloadBoard(id: string) {
  const link = document.createElement('a')
  link.href = exportUrl(id)
  link.download = ''
  link.click()
}

const copySchema = z.object({
  id: z.string(),
  saved_at: z.string(),
  // The person whose call it came before; null once they are gone.
  by: z.string().nullable(),
  reason: z.enum(['key', 'restore']),
  elements: z.number().int(),
})
export type BoardCopy = z.infer<typeof copySchema>

export const copiesKey = (boardId: string) => ['board-copies', boardId] as const

/** Copies saved before an API key with full access changed people's work, newest first. */
export function listCopies(boardId: string) {
  return fetchJson(`/api/boards/${boardId}/copies`, z.object({ copies: z.array(copySchema) })).then(
    (body) => body.copies,
  )
}

export function restoreCopy(boardId: string, copyId: string) {
  return fetchJson(`/api/boards/${boardId}/copies/${copyId}/restore`, z.null(), {
    method: 'POST',
  })
}

/** The workspace a board is in, for a link that may lead into another one. */
export function boardWorkspace(id: string) {
  return fetchJson(
    `/api/boards/${encodeURIComponent(id)}/workspace`,
    z.object({ id: z.string() }),
  ).then((found) => found.id)
}
