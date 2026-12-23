---
title: Columns, filters and views
description: Show fields as columns, filter the rows and save filters as views.
---

:::note[Needs Planning]
Planning is on in a new tiko, and always on on the [public demo](https://demo.tiko.run). An instance set up before keeps the switch where it was; an admin turns it on in **Settings → Stages and people**.
:::

## Columns

With Planning on, a Gantt can show fields as columns between the task titles and the timeline: Priority, Size, Team, or any field of your own, such as Quarter or Budget code.

- **Show or hide a field:** click **+** at the end of the column headers, or type a new one. A Gantt shows up to 10 columns.
- **Resize a column:** drag the right edge of its header. Double-click the edge to bring back the usual width. Each Gantt keeps its own widths.
- **Collapse a column:** click its name to fold the column into a thin strip, and click the strip to open it again at the same width. Everyone on the board sees it folded.
- **Sort by a column:** click the arrow at the right of its name: ascending, descending, then off. Shift+click adds the column as the next key, up to three. The arrow in the task column sorts by Name, Start or End. Children stay under their parent, empty values go last, and the order is yours alone: others on the board keep theirs. Your browser remembers the sort for this Gantt; **Clear sort** (×) brings back the order the rows were dragged into. While a sort is on, rows cannot be moved within the Gantt, indented or outdented.
- **More columns than room:** on the board a Gantt always keeps at least 240px for the timeline. Columns that do not fit hide behind a **+N** button in the column header; click it to open the expanded view, where every column shows. If the columns are wider than the window there too, they scroll sideways with the timeline instead of staying put.
- **Pick a type for a new field:** **Text**, **Number** or **List**. A number cell takes only a number, such as 3 or 2.5. A list field has its options, such as Q1, Q2, Q3, and a cell picks one. The type stays as it was made; change a list's options in **Settings → Stages and people → Fields**. A cell that holds an option you removed keeps it until someone picks another.
- **Show a field from your tracker:** click **+**, then **From a tracker…**, and find the field by name, such as Leading team, Quarter or Planned launch. The column shows what each task says in the tracker and cannot be typed in: change the value in the tracker and the cell follows on the next refresh. A task without that field, or one your token cannot see, shows an empty cell, and a tracker cell never shows its parent's value. Each person reads with their own token, so two people may see different values, as they may see different statuses. Only short fields are offered: status, options, people, numbers, dates, labels, versions, sprints and single lines; long text never is. A tracker gives up to 20 fields. Fields come from Jira Data Center and Jira Cloud for now, and from the demo tracker on a demo.
- **Fill a cell:** type a value straight into it, up to 100 characters, or pick an option. `Enter` or a click elsewhere saves it, `Esc` keeps the old one.
- **Inherit from the parent:** an empty cell shows the parent row's value in gray. Type a value to override it for that row and its children; clear it to inherit again.

### Fields

Fields belong to the whole tiko, so every Gantt can show the same ones. Values live in the rows of each Gantt and never go to the tracker.

- **Rename fields or add your own** in **Settings → Stages and people → Fields**.
- **Archiving** a field keeps the values in the rows, and only active fields count toward the 50 a tiko can have; **Restore** needs a free place.
- **Priority, Size and Team** are ordinary fields: rename them or archive the ones your team does not use.

## Filters and views

With Planning on, a strip above the Gantt filters its rows by any field or by person.

- **Add a filter:** click **+ Filter**, pick a field or **Person**, then tick the values. A column from your tracker filters by each of its values, so "Doe, John" stays one name. Click a chip to change its values, or its **×** to drop it.
- **Matching:** values of one field match any of them; different fields must all match. A value such as "Q4, Q1" matches each part.
- **Inherited values** count, so a child matches its parent's Quarter. The parents of matching rows stay visible, and so do the rows under a match that leave the field empty, such as the epics of a hypothesis filtered by its teams. A row with another value hides with its empty rows, unless a row under it matches on its own.
- **Team** also matches rows where a person of that team has a stage, so you can see where a team takes part across other teams' tasks.
- **Plan status** narrows the plan to what needs talking about: **Blocker** and **Risk** pick tasks with a [flagged stage](../stages/#stages) that is not done, **Overdue** picks tasks that are not done where the task or one of its open stages ended before today, **Done** and **Not done** follow the done marks. It picks tasks without subtasks and shows the groups above them. A task that follows its tracker without a due date is never overdue by its own end, since tiko only guessed it; its open stages still count.

The filters belong to the Gantt, like its scale.

### Save a view

**Save as view** stores the filters under a name for the whole tiko. Every Gantt lists saved views as pills above its rows: click a pill to apply it, click it again to show every task. Delete views in **Settings → Stages and people → Views**.
