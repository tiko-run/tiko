# Feature Specification: Bold, italic, links and lists in text

**Feature Branch**: `feat/rich-text`, on top of `feat/gantt-move-rows`

**Created**: 2026-12-23

**Status**: Approved by the owner at G2 on 2026-12-23, with lists added.

**Input**: Text on the board has one look per element, and any words can only be words: a link cannot sit under them. People asked for formatting inside a note, for links on words, and for a choice of how a link looks.

## Why

- A note often holds one line that matters and three that explain it. Today they look the same, or the whole note is bold.
- A link shows its address. "The contract" with the address under it says more than `drive.example.com/…/edit`.
- Which fog does this clear: "what here matters, and where is the rest of it?"

## Decisions

### What people get

1. **Bold, italic, strikethrough and links** on any part of the text, and **bulleted and numbered lists** of one level, in sticky notes, texts and shapes. Nothing else: no headings, colors or sizes inside a text. Frame titles, arrow labels, code and Gantt rows stay plain.
2. **While a text is edited, the element's bar shows B, I, S, a link button and the two lists.** Typing `- ` or `1. ` at the start of a line begins a list; Enter on an empty item ends it. Keys: `⌘B`, `⌘I`, `⇧⌘X`, and `⌘K` for a link; outside an editor `⌘K` is the search as before. The shortcuts window lists them.
   - Rejected: a bar over the selected words. In a turned or zoomed note it lands in the wrong place, and a click on it must not end the editing.
3. **A link goes under words** in three ways: select them and paste an address; select them and press `⌘K`; or press the link button.
4. **The link form has the address, the words, and three ready looks:** Short (what a bare address shows today), Full, and Title. Title is offered for links inside tiko, where the name is known: a board's name or an element's first words. A pasted address stays a bare link, shown short, until someone opens the form on it. The form also removes the link.
5. **A link never hides where it leads.** Words that read as an address of another site are replaced by the real address, and pointing at any link shows its address, as today.
6. **The bold button outside editing stays** and makes the whole element bold, as now. Bold words inside a bold element are heavier still.

### How it is stored

7. **The words stay in `text`; a formatted element also keeps `markdown`,** the same words with marks. It is shown formatted only while `markdown` without its marks equals `text`; otherwise `text` is shown, plain. Formatting writes both in one change. An element without marks has no `markdown`.
   - So search, votes, the preview on Home, the far view, turning into code and every reader of the API go on reading clean words.
   - An older tab, an older tiko importing the board, or a caller that sets only `text` leaves clean words and at worst loses the marks. The same goes for two people who edit one note at the same moment.
   - Rejected: Markdown in `text` with a flag beside it. An edit that knows nothing of the flag would turn `5*3*2` into an italic 3, and `text` would stop being the words for everyone who reads it.
   - Rejected: the editor's own JSON, which ties boards and the API to one library.
8. **The marks are `**bold**`, `*italic*`, `~~struck~~`, `[words](address)`** and a backslash before a literal mark. A line that starts with `- ` or `1. ` is an item of a list, and `text` keeps these signs, so a list reads as one everywhere. A mark opens before a letter or sign, closes after one, and never crosses a line break. `_` marks nothing. A bare address is a link as today, and nothing inside it is a mark. A broken mark is shown as typed.
9. **One small parser,** ours, checked by shared cases in TypeScript and Python; Python only takes the marks off. Text becomes elements of the page, never HTML. Only `http`, `https` and `mailto` addresses become links.
10. **The limits on `text` stay and count the words.** `markdown` holds up to 10 000 characters; a link that would pass it is refused with a message.
11. **Edits are saved when the field is left,** whole, as now. Undo then takes the whole edit back in one step.

### The editor

12. **Lexical** (MIT), about 90 KB compressed, loaded when a board that can be edited is idle, never for viewers and guests. It reads and writes through our parser. If it cannot load, a plain text opens today's field, and a formatted one asks to reload the page.
    - Rejected: Tiptap, about 123 KB for the same features. Rejected: our own editor on `contenteditable`, which loses on Chinese input and on paste.
13. **Pasted formatted text** keeps bold, italic, strikethrough and links, and drops the rest. Typed marks other than a list's stay characters: `2*3*4` must not turn italic under someone's hands.

### API and MCP

14. **Notes, texts and shapes take `markdown` in place of `text`** in a write; both together answer `422`. The server stores the words in `text`. A write of `text` alone removes the marks. A read gives `text` as the words, always, and `markdown`, `null` on elements without marks. An addition to v1: callers of today see no change. MCP names the marks and says anything else is shown as typed.
    - Notes agents wrote before with literal `**` stay as they are; the guide says how to write them anew.

## Done when

- [x] Shared cases for the parser: nesting, escapes, broken marks, marks inside words, brackets in addresses, unsafe addresses, long text in linear time; whatever the editor writes reads back the same.
- [x] Blank lines, spaces at the ends and an old plain text are byte for byte the same after opening and leaving the editor.
- [x] Two documents: one person bolds while another edits the words; the note ends with one side's words, readable and plain.
- [x] `markdown` survives a save, a board file, a vote's lock, an element's lock and a copy.
- [x] Two windows and a guest see the same formatting; one Undo takes an edit back.
- [x] In the editor, board keys (`N`, Backspace, `⌘A`, `⌘D`) stay in the text, and the board does not scroll under it.
- [ ] By hand in Chrome, Safari and Firefox: Russian and Chinese input, also at the character limit; paste from a web page; a turned note; 50% and 200% zoom; a note whose font shrinks to fit.
- [x] `make check`, `make smoke`, `make licenses` green; `THIRD_PARTY.md`, guide, API contract, `DESIGN.md` and `CHANGELOG.md` updated.

## Slices

1. `text-marks`: the parser, showing marks, API and MCP (Decisions 1, 5, 7 to 10, 14).
2. `text-editor`: the editor, its buttons and keys, links on words (Decisions 2, 3, 6, 11 to 13).
3. `link-looks`: the link form with its three looks (Decision 4).

All three go in one PR.

## Out of scope

- Titles of pages outside tiko: the server would have to visit addresses people paste, which needs its own protection.
- A card over a link with a preview, Open and Copy.
- Bold, italic and links that format as you type.
- Lists inside lists, checkboxes, headings, colors and sizes inside a text.
- Two people typing in one note at the same time.
