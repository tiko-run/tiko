# Plan: Jira link types that count as children

## Backend

- `domain/settings.py`: `jira_child_links: list[str] | None` in `SettingsIn` (pattern `^link:\d+:(in|out)$`, at most 10), stored like `jira_start_field`, cleared on a site change, shown in `JiraView.child_links`, passed in `JiraCredentials.child_links`.
- `api/settings.py`: `GET /api/settings/jira/link-types` next to `date-fields`: `[{id: "link:<id>:out", name: "is parent of"}, …]` from `GET /rest/api/2/issueLinkType`, two items per type.
- `adapters/tasks/jira_dc.py` (Cloud inherits): `link_types()`; in `related`, run `_linked` when links are asked or child links are set; a found link whose group id is chosen becomes `Related(group=CHILDREN, label="Child issues", kind="under")`; without `links` keep only those. Dedup against parent-field children by key.

## Web

- `api/settings.ts`: `child_links` in the Jira view, `jira_child_links` in the change, `getJiraLinkTypes`.
- `TaskSource.tsx`: `ChildLinks` under `StartField`, a dropdown of checkbox items with the chosen ones on the button ("is parent of, contains" or "None"), same width rules as the start date list.

## Docs

- Guide: Task source page and the Gantt bring-along page, one paragraph each. CHANGELOG line.
