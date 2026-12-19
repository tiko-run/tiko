# Feature Specification: People and teams from a webhook

**Status**: G1 approved 2026-11-29; architecture review applied; G2 approved 2026-11-29.

**Input**: Early users want to standardize Gantt planning across several units. Planning's people and their teams are typed by hand in Settings today, one by one, and kept current by hand when a team changes. Their team structure lives in a spreadsheet or a script, not in tiko. Directories (Keycloak, LDAP) and trackers mostly hold access groups, not planning teams, and a workspace may read several trackers with different groups. So tiko takes people from one place the team already keeps, and the sender shapes the data.

## Why

- Which fog does this clear: "who is in which team right now?" The people a plan stages and loads are the ones the team's own list says, without retyping.
- What this spec does not give: accounts (a person in Planning is not someone who signs in), single sign-on, connectors to directories or trackers, outgoing webhooks, reading other systems' payload formats.

| Principle | How the feature passes it |
|---|---|
| Truth | Names and teams of a webhook's people are what the sender last sent; the list says where each person comes from. |
| Clarity | One address, one JSON shape, one answer that says what changed. |
| Room to arrange | Stages, time off and plans stay in tiko; a delivery never touches a board. |
| Calm | A delivery changes only the People list; nobody is deleted, people who left are archived. |
| Trust | Only a workspace admin makes a webhook; its secret is shown once and can be replaced; every delivery is logged without its data. |

## Decisions

### Incoming webhooks

1. **A webhook belongs to one workspace and does one thing.** A workspace admin makes one in a new **Settings → Webhooks** section: a name and a kind. The first kind is **People and teams**; later kinds plug into the same core. A webhook is not an API key: no person stands behind it and it can only do its kind. Webhooks are off on the demo, as API keys are.
2. **A third way in.** A delivery is neither a session nor an API key. The request gate resolves the webhook from its secret, never reads a session cookie on that route, and runs the delivery inside the webhook's own workspace; nothing falls back to a default workspace. Webhooks are stored next to API keys, across workspaces, each naming its workspace.
3. **Address and secret.** `POST /api/hooks/<id>` with `Authorization: Bearer <secret>`. tiko finds the webhook by the secret's hash and only then compares the id, as it does for keys. The secret is shown once, and replacing it ends the old one on the next request: nothing caches it. A wrong secret, a wrong id, a paused or a removed webhook all answer the same `401`, and a `401` is never logged as a delivery.
4. **One delivery, all or nothing.** A JSON body up to 1 MB; a larger one answers `413`. The kind first plans the whole delivery, then applies the plan in one transaction under the workspace's lock, or answers `422` naming the first problem by its index and field, never by a name or an address, and changes nothing. A good delivery answers `200` with what changed. Open boards hear about Planning once after the change, and not at all when nothing changed.
5. **Limits.** A webhook takes 60 authenticated deliveries an hour; wrong secrets spend a budget per address, so guessing is slow and cannot use up a real webhook's budget. 20 webhooks per workspace. Past a limit `429` with `Retry-After`.
6. **The log.** The webhook's page lists its last 50 deliveries: when, the answer code, what changed or the error as Decision 4 words it. Bodies are never kept.

### People and teams

7. **Shape.**

   ```json
   {
     "people": [{"name": "Ann Lee", "key": "ann@example.com", "teams": ["Payments"]}],
     "missing": "archive"
   }
   ```

   `name` as in Planning (up to 80 characters), `teams` up to 10 of up to 40 characters, `key` optional: any stable id from the sender, such as an e-mail address or an employee number, up to 200 characters, compared exactly. At most 2000 people a delivery. A workspace holds at most 5000 people, archived included; a delivery that would pass it answers `422` and applies nothing.
8. **Matching.**
   - With a `key`: the person with that key in the workspace. Keys are unique per workspace. An unknown key never falls back to the name: it is a new person.
   - Without a `key`: by name ignoring case, only among people without a key: first this webhook's own, then hand-kept ones, archived included. More than one candidate, or the same name twice in the delivery, adds a new person instead of guessing. When only another webhook's person has the name, with a key or not, it is theirs (Decision 11), not a second person.
   - The same key twice in one delivery is a `422`.
   - Without keys a rename is the old person archived and a new one added; stages stay on the old person. The guide recommends keys for this reason.
9. **The webhook owns name and teams.** People a webhook sent show "From <webhook name>" in the People list. Changing their name or teams by hand answers `409` naming the webhook; time off and stages stay hand-kept. Removing a webhook keeps its people and makes them ordinary, hand-kept ones.
10. **The list decides who is archived.** With `"missing": "archive"` (the default) every delivery sets `archived` for this webhook's people: listed people are active, people it sent before and left out now are archived. Stages keep pointing to archived people. Archiving one of its people by hand lasts until the next delivery. With `"missing": "keep"` a delivery only adds, changes and unarchives the people it lists, and hand archiving sticks.
11. **One owner per person.** A person owned by another webhook is left as it is and counted as "owned elsewhere". A hand-kept person matched by Decision 8 becomes this webhook's. People typed by hand or owned by another webhook are never archived by it.
12. **The answer.** `{"added": 3, "changed": 2, "archived": 1, "unarchived": 0, "owned_elsewhere": 0}`, the same in the log.
13. **Teams are names.** Teams stay free names, as in Planning today: a new name in a delivery is a new team.
14. **Planning off.** A People and teams webhook can be made at any time; while Planning is off in its workspace a delivery answers `409` and is logged, and nothing changes.
15. **Who sees what.** The webhook's name is the only trace a person carries: the `key` and the owner are stored but never sent to members, guests of a public link or a `.tiko` export. A `.tiko` import still adds time off to a webhook's person and never changes its name or teams. API v1 and MCP `read_planning` show the webhook's name too, so an agent knows where a person's name and teams change.

### By hand and in the guide

16. **Import in Settings (slice 2).** Settings → Planning → People gets **Import…** for everyone who may add a person (since 2026-12-19; first for a workspace admin): a CSV file or a pasted table with `name` and `teams` (separated by `;`). It uses the same plan step, so the preview is what applies. Imported people are hand-kept and get no key; a webhook's people are left as they are and counted as owned elsewhere. "Archive people who are not in the file" is off by default, offered to a workspace admin only, and archives only hand-kept people, never a webhook's or a tracker's.
17. **Guide.** A page with the shape, `curl`, and a short Google Apps Script that sends a spreadsheet's rows on a time trigger (every 15 minutes), so a team keeps its list in a sheet and tiko follows. The privacy page says backups hold the keys.

### Who sees the people

18. **One People list per workspace, as today.** Planning's people, stage types and fields are the workspace's shared library: every member sees the same people in Settings and in a stage's people picker, and a person's load counts every Gantt they are staged on. A delivery adds nobody to a board or a plan: a person shows on a plan only when someone stages them. Units that need separate lists use separate workspaces.

## Requirements

- **FR-001**: A workspace admin MUST be able to make, pause, rename, replace the secret of and remove a webhook, with its last 50 deliveries shown.
- **FR-002**: A delivery MUST run in its webhook's workspace only, authenticate as Decisions 2–3 say, and apply all or nothing within the limits of Decisions 4–5.
- **FR-003**: A People and teams delivery MUST apply as Decisions 7–15 say.
- **FR-004**: Settings MUST import a CSV or a pasted table by Decision 16, with a preview equal to what applies.
- **FR-005**: The guide MUST show the shape, `curl` and the spreadsheet script (Decision 17).
- **FR-006**: No new dependency, no new ENV variable; everything runs without keys.

## Testing

- **Core**: a delivery lands only in its webhook's workspace, also with a stray session cookie; wrong secret, wrong id, replaced, paused and removed all `401` and stay out of the log; the per-address budget for wrong secrets; `413`; `429`; all or nothing; one live notice per change and none without one; errors without names or addresses; a member who is not an admin cannot see or make webhooks; off on the demo.
- **People**: matching by key, an unknown key, name fallback among keyless people only, two candidates, duplicates in a delivery, a rename with and without keys, archive and unarchive under both `missing` modes, hand archiving, owned elsewhere, the `409` on name and teams, removing a webhook, the 5000 cap, Planning off, no `key` in the Planning view, the public view or a `.tiko` export, a `.tiko` import adding time off to an owned person.
- **Import**: CSV and pasted table, the preview equal to what applies, the archive box off by default, limited to hand-kept people and to an admin.
- **By hand**: the guide's script against a stand, a sheet edited, the People list following.

## Slices

1. `hooks-people`: the core, the People and teams kind with its plan and apply steps, Settings → Webhooks, the guide.
2. `people-import`: Import… in Settings on the same plan step.

## Out of scope

- Single sign-on and connectors to directories or trackers: a sender can be a script that reads them.
- Accounts made from people, invites.
- Reading other systems' webhook formats or mapping fields in tiko: the sender sends tiko's shape.
- Outgoing webhooks.
- People lists per board or per Gantt.
