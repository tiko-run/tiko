# Feature Specification: Jira link types that count as children

**Status**: Approved at G1 and G2 (2026-11-29).

**Input**: A unit plans hypotheses in Jira and ties each hypothesis to its epics with a link ("is parent of"), not with Epic Link or Parent Link. Spec 059 brings children into a Gantt only through parent fields, so those epics come as a link group and land next to the hypothesis instead of under it. Many Jira sites build hierarchy with links this way.

## Why

- Which fog does this clear: "what is this goal made of?" when the tracker says it with links. The plan shows the same tree the team sees in Jira.
- What this spec does not give: links as children on the canvas, writing links back, other trackers (Linear and GitHub have real sub-issues).

| Principle | How the feature passes it |
|---|---|
| Truth | Only link types the admin chose count as children, in the direction Jira names them. |
| Clarity | One setting next to the start date field, in the tracker's own words. |
| Calm | Nothing changes until a link type is picked; existing rules keep working. |

## Decisions

1. **The admin picks link types with a direction.** Settings → Task source, under Start date field, gets **Links that count as children**: a list of the site's link types, each direction its own item in Jira's words ("is parent of", "contains"). The choice is stored per site like the start date field, as group ids of spec 059 (`link:<type id>:out|in`), at most 10. Empty by default. Moving to another site clears it.
2. **Such links are children.** For a task X, a linked task Y on a chosen direction comes in the `children` group with kind `under`, not in its link group. It nests under X, counts in "Child issues", and follows "what is under them too", so a hypothesis brings its epics and their stories in one go. A task that is both a parent-field child and a link child lands once.
3. **Rules keep working.** Rules store `children`, so a plan's rule for Hypothesis starts bringing link children once the setting is on, with no change to the rule. A rule that ticked the old link group simply finds it empty.
4. **The opposite direction stays a link.** Choosing "is parent of" does not make "is child of" anything new: on the epic, the hypothesis still comes as a link group, unticked.
5. **Agents get it with no change.** The API and MCP bring along by group ids (spec 059, Decision 16); link children arrive in `children`, so `read_relations` and `add_row` with `bring` include them for an agent as for a person. Choosing link types stays an admin setting in the app, not in the API.
6. **Jira only.** Data Center and Cloud. The demo tracker reads no Jira settings and stays as it is; tests use recorded Jira answers.

## Requirements

- **FR-001**: Settings MUST list the site's link types per direction and store at most 10 chosen ones per site.
- **FR-002**: The Jira adapters MUST return chosen-direction links as `children`/`under`, also when the call asks for no links.
- **FR-003**: No new dependency, no new ENV variable, no change to the Gantt or rule format.

## Testing

- Adapter tests with recorded issue links: chosen direction becomes children, the other stays a link, a task in both lands once, a call without links still returns link children.
- Settings tests: the list of link types, the cap, cleared on a site change.
- Stand: on a Jira site with link hierarchy, a hypothesis brings its linked epics under it.
