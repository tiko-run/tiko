# Feature Specification: Gantt columns from tracker fields

**Status**: G1 and G2 approved 2026-11-29; architecture review and EGM review applied.

**Input**: Teams plan in Gantt with facts their tracker already keeps: the leading team, a unit, an estimate, a quarter, a planned launch date. Today a Gantt column is free text typed by hand, so these facts are retyped and drift from the tracker. Teams also want a column to hold a number or one value out of a list, not only text. What one team keeps in its tracker another does not, so tiko names no field: people pick the fields they need.

## Why

- Which fog does this clear: "what does the tracker say about this task?" next to its plan, without opening every task.
- Principles: [Why tiko](../../docs/guide/src/content/docs/why.mdx).

| Principle | How the feature passes it |
|---|---|
| Truth | A tracker cell shows only what the task says in the tracker, cannot be edited in tiko and never borrows a parent's value. |
| Clarity | One "+" in the column header, two paths: a field of your own or a field of a tracker. |
| A fresh angle | Tracker facts sit next to stages and people, where the plan is made. |
| Room to arrange | Each Gantt picks its own columns and their order. |
| Calm | A tracker reads only the fields the workspace defined for it, at most 20; nothing is pulled "just in case". |

## Terms

- **Task source**: a tracker connection of the instance, such as Jira DC, Jira Cloud, Linear, GitHub, CalDAV or the demo source (`backend/app/domain/sources.py`).
- **Field**: a column definition of a workspace. Its **kind** is `own` (values typed in tiko) or `tracker` (values read from a task source).
- **Column**: a field shown on one Gantt.

## Decisions

### Fields and columns

1. **Fields per workspace, columns per Gantt.** A field is defined once per workspace, as today; each Gantt picks which fields it shows as columns and in which order. Values of an own field live in the Gantt's rows, as today, and hiding a column keeps them.
2. **Limits.** Up to 10 columns per Gantt (today 6). Up to 50 active fields per workspace; archived fields do not count, and Restore is refused while 50 are active. Archive and Restore in Settings → Planning stay the way to clean the list; there is no delete. A Gantt that already shows an archived field keeps the column, as today.
3. **Priority, Size and Team become ordinary.** Today they cannot be archived. From now on all three can be renamed and archived like any field; seeding stays idempotent and never brings an archived one back, since nothing is deleted. Team keeps its id `team`, so its filter still offers people's teams next to its own values, as today.
4. **Own fields have a type**: `text`, `number` or `list`, set when the field is made and never changed; existing fields become `text`.
   - A `list` field holds up to 50 options of up to 40 characters; options can be added and removed, and a cell picks one. A removed option stays in the cells that hold it, shown as text, until someone changes the cell.
   - The web app and the API's Gantt writes check a new value against its field's type and refuse one that does not fit. Board documents keep values as strings, so an older or imported value that does not fit is shown as it is.
5. **Who.** Anyone who may edit a Gantt makes, renames and archives fields, as today.

### Tracker fields

6. **A tracker field** names a task source, that source's site, and the tracker's field id. Its type is the tracker's. Its name defaults to the tracker's field name; when the name is taken in the workspace, the source's name is added, such as "Priority (Jira)". It can be renamed.
7. **Picking.** "+" → "From a tracker" → the task source → the field, found by name. The list comes from the site field list the Jira adapter already reads and keeps for 10 minutes per site and token. It shows each field's name, type and id, and the project of a field that belongs to one project (team-managed projects in Jira Cloud). System fields such as labels, components, versions and sprint are offered next to custom ones. There is no project step.
8. **Short types only.** A source offers only these types and gives each value as a list of strings, one item for a single value:

   | Jira type | Values |
   |---|---|
   | single select, radio | the option |
   | multi-select, checkboxes, labels, components, versions | each name |
   | cascading select | `Parent / Child` |
   | user, multi-user, group | each display name |
   | number | the number, without a trailing `.0` |
   | date, date-time | the day as `YYYY-MM-DD`, shown in the app's date format |
   | single-line text, URL | as is |
   | priority, resolution | the name |
   | sprint | the active sprint, else the last one |
   | team (Advanced Roadmaps) | the team's name |

   Long text, comments, time tracking, links and service-desk types are never offered. A cell joins the items with ", " and cuts each at 100 characters with "…".
9. **Read only.** A tracker cell cannot be typed in, in the web app or through the API (`422`). Its tooltip names the source and the field. A tracker cell shows its task's value or nothing: it never shows a parent row's value, because tiko cannot tell an empty field from one the task's project lacks or the person's token cannot see.
10. **Reading.** Every read of a task by a source (lookup, refresh, search, children and links) asks for the tracker fields the workspace defined for that source, in the same request, the way the start date field is asked for today. A source takes at most 20; adding a 21st is refused. The values are stored with the task in the person's task cache of that workspace, apart from the mini-card's rows. Each person reads with their own token, so two people on one Gantt may see different values, as they may see different statuses today. A new field's cells stay empty until the task's next refresh, which the web app starts at once.
11. **Who sees a value.** A value is part of its task. A member sees it when their token sees the task. A guest of a public link sees field names and task keys only, as today.
12. **Filters and views.** A tracker column filters like any other, each item separately, so "Doe, John" stays one value; saved views keep it by the field's id.
13. **Trackers.** Jira DC and Jira Cloud in this spec, through an optional port a task source may implement: list its short fields, and read chosen fields with a task. The demo source implements it with three made-up fields, so the feature works without keys. Linear, GitHub and others plug into the same port later.

### Around it

14. **API and MCP.** Additive only. A field gains `kind`, `type`, `options` and `source`; a value stays a string, a tracker value's items joined by ", ". `read_gantt` shows tracker values. The OpenAPI contract of spec 046 is regenerated.
15. **`.tiko` files.** Export carries each field's kind, type, options and source with its site and tracker field id. Import matches an own field by name as today and keeps its type. An imported tracker field reuses a field of this workspace only when the source kind, the site host and the tracker field id all match. When they do not, it is added as a new tracker field if this instance has a source of that kind on that site host, named as Decision 6 says, else as a `text` field without values. An imported column never shows another tracker field's values.
16. **Width.** A column keeps its 88 px; with ten columns the Gantt scrolls sideways, as it does now. Adjustable widths are a separate idea.

## Requirements

- An editor can make a `number` or `list` field, and the Gantt refuses a value that does not fit its type.
- Archiving frees a place under 50; Restore at 50 is refused with the reason.
- Priority, Size and Team can be archived and stay archived after a restart.
- An editor can add a Jira field as a column on any Gantt in a few clicks, find it by name among hundreds, and see its values on every task that has it.
- A tracker cell cannot be changed through the web app, API v1 or MCP.
- A multi-value field filters by each value, also when a value holds a comma.
- The demo instance shows tracker columns without any key.
- A `.tiko` file with typed and tracker fields imports on another instance without losing own values.

## Testing

- Domain: type checks, list option removal, the 50 limit with archive and restore, Priority, Size and Team archivable, the 20-field cap.
- Jira adapter: each short type from recorded answers of DC and Cloud, long types never offered, fields asked in every read path.
- API: tracker field writes answer `422`; `read_gantt` and the OpenAPI contract show kind, type and source.
- Web: picker search among many fields, read-only cell, filter by an item with a comma.
- Before slice 3, on a stand: Jira ignores unknown field ids in `fields`, including the Cloud bulk fetch; Jira DC gives a sprint as a `…Sprint@…[name=…]` string; the shape of the Advanced Roadmaps team field on DC and Cloud.

## Slices

1. **`columns-10`**: 10 columns per Gantt; archived fields out of the 50, Restore checks it; Priority, Size and Team ordinary.
2. **`column-types`**: `number` and `list` own fields, checked on write, in `.tiko`, API v1 and MCP. It does not depend on tracker fields and can ship on its own.
3. **`tracker-columns`**: the port, Jira DC and Cloud and the demo source, the picker, values with every read, read-only cells, `read_gantt`, `.tiko` tracker fields, the guide page.
4. **`tracker-filters`**: filters and saved views on tracker columns.

## Out of scope

- Writing a value back to the tracker; a button that sends plan dates to Jira is its own idea.
- A ready-made "Team" column or any field tiko picks for people.
- Deleting a field.
- Fields outside Gantt; a later module reuses these fields.
- A project step in the picker, computed columns, a column joining fields of several trackers, a `date` type for own fields.
- Adjustable column widths.
- Tracker fields from Linear, GitHub and CalDAV.
