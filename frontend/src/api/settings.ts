import { z } from 'zod'
import { fetchJson } from '@/api/client'

const jiraKind = z.enum(['dc', 'cloud'])
const tokenState = z.enum(['none', 'set', 'unreadable'])

const settingsSchema = z.object({
  provider: z.enum(['demo', 'jira']),
  refresh_interval_s: z.number(),
  secret_key_configured: z.boolean(),
  jira: z.object({
    base_url: z.string().nullable(),
    token_state: tokenState,
    /** Found from the site itself; null while no URL is set. */
    kind: jiraKind.nullable().default(null),
    /** The field a task's start is read from; null finds it by name. */
    start_field: z.string().nullable().default(null),
    /** Link directions (`link:<id>:out`) whose tasks count as children. */
    child_links: z.array(z.string()).default([]),
  }),
  /** Whether board owners may make a public link. */
  public_links: z.boolean(),
  /** Whether people may make API keys in this workspace. */
  api_keys: z.boolean().default(false),
  /** Whether a key may change and remove everyone's work. */
  full_keys: z.boolean().default(false),
  /** Icons for task types, by lowercased type name. */
  type_icons: z.record(z.string(), z.string()).default({}),
  /** How many keys are live; sent to an admin only. */
  api_keys_live: z.number().nullish(),
  // Set in the environment by whoever deployed tiko; the form shows them read-only.
  locked: z.array(z.enum(['provider', 'jira_base_url'])).default([]),
})

export type Settings = z.infer<typeof settingsSchema>

export type SettingsChange = {
  provider?: 'demo' | 'jira'
  refresh_interval_s?: number
  // An omitted token keeps the stored one.
  jira?: { base_url: string; token?: string }
  // Empty goes back to finding the field by name.
  jira_start_field?: string
  // Replaces the whole list.
  jira_child_links?: string[]
  public_links?: boolean
  api_keys?: boolean
  full_keys?: boolean
  // Replaces the whole map.
  type_icons?: Record<string, string>
}

export function getSettings() {
  return fetchJson('/api/settings', settingsSchema)
}

export function saveSettings(change: SettingsChange) {
  return fetchJson('/api/settings', settingsSchema, {
    method: 'PUT',
    body: JSON.stringify(change),
  })
}

export function testJira(input: { base_url?: string; token?: string; email?: string }) {
  return fetchJson('/api/settings/jira/test', z.object({ ok: z.boolean(), user: z.string() }), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

const dateFieldsSchema = z.array(z.object({ id: z.string(), name: z.string() }))
export type DateField = z.infer<typeof dateFieldsSchema>[number]

/** The Jira site's own date fields, read with the admin's token. */
export function getJiraDateFields() {
  return fetchJson('/api/settings/jira/date-fields', dateFieldsSchema)
}

const linkTypesSchema = z.array(z.object({ id: z.string(), name: z.string() }))

/** The Jira site's link types, one item per direction in Jira's words. */
export function getJiraLinkTypes() {
  return fetchJson('/api/settings/jira/link-types', linkTypesSchema)
}

const trackerSchema = z.object({
  provider: z.enum(['demo', 'jira']),
  base_url: z.string().nullable(),
  kind: jiraKind.nullable().default(null),
  /** The person's own Jira Cloud e-mail. */
  email: z.string().nullable().default(null),
  /** The person's own credentials by tracker. */
  tokens: z.record(z.string(), tokenState),
  /** Who the token just saved signs in as. */
  connected_as: z.string().nullable().default(null),
})
export type Tracker = z.infer<typeof trackerSchema>

/** The signed-in person's own tracker token. */
export function getTracker() {
  return fetchJson('/api/me/tracker', trackerSchema)
}

/** A tracker's id: `jira`, or one the registry gives a token form. */
export type TokenSource = string

export function saveTrackerToken(token: string, source: TokenSource = 'jira', email?: string) {
  return fetchJson('/api/me/tracker', trackerSchema, {
    method: 'PUT',
    body: JSON.stringify({ token, source, ...(email && { email }) }),
  })
}

export function removeTrackerToken(source: TokenSource = 'jira') {
  return fetchJson(`/api/me/tracker?source=${source}`, z.null(), { method: 'DELETE' })
}
