---
title: Search and commands
description: Find anything on a board, filter cards and run commands from one palette.
---

Press `⌘K` (`Ctrl+K`) to open the palette. It finds any text on the board, arrow labels and cards by key, title, status or assignee included, and moves the board to the match. `⌘Enter` selects all results.

**Paste a link** to a board or to one of its elements and press `Enter` to go there.

## Filter the results

Type a filter and pick a value from the suggestions; it turns into a chip.

| Filter | Example |
|---|---|
| Assignee | `@anna` |
| Status | `status:review`, `status:"in review"` |
| Type | `type:bug` |
| Priority | `priority:high` |
| Frames and modules only | `#sprint` at the start |

- **Same field:** several chips of one field match any of them.
- **Different fields** must all match.
- **Backspace** in an empty input turns the last chip back into text.

## Run commands

The same palette runs app commands: add a card, sticky note, frame, reminder or module, switch the theme, open settings, create or rename a board. Each command shows its shortcut. Other boards whose name matches appear as "Go to board".

Start the query with `>`, or press `⌘P` (`Ctrl+P`), to list only commands and boards.
