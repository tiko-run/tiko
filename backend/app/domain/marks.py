"""The words of a text without its marks (spec 068).

The marks are `**bold**`, `*italic*`, `~~struck~~`, `[words](address)`, items that start with
`- ` or `1. `, and a backslash before a literal mark. The web app shows them; the server only
takes them off. The same reading as frontend/src/lib/marks.ts, checked by marks.fixtures.json.
"""

import re

# What JavaScript calls a space, which is not quite what Python does.
_WS = "\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_SPACE = re.compile(f"[{_WS}]")
# ASCII: a dotless `ı` is no `i` in JavaScript either.
_ANY_CASE = re.IGNORECASE | re.ASCII
_ADDRESS = re.compile(f'https?://[^{_WS}<>"“”«»]+', _ANY_CASE)
_AFTER = ".,;:!?'*~’…。，"
_CLOSES = {")": "(", "]": "["}
_HREF = re.compile(f'(?:https?://|mailto:)[^{_WS}<>"()]+', _ANY_CASE)
_ITEM = re.compile(r"- |[0-9]{1,3}\. ")
_ESCAPED = "\\*~[]-."
_SIGN = {"strike": "~~", "bold": "**", "italic": "*"}


def _trimmed(address: str) -> str:
    seen = {sign: address.count(sign) for sign in "()[]"}
    end = len(address)
    while end > 0:
        last = address[end - 1]
        opens = _CLOSES.get(last)
        if seen[last] <= seen[opens] if opens else last not in _AFTER:
            break
        if opens:
            seen[last] -= 1
        end -= 1
    return address[:end]


def _blank(line: str, at: int) -> bool:
    return not 0 <= at < len(line) or bool(_SPACE.match(line[at]))


class _Mark:
    def __init__(self, which: str, run: int) -> None:
        self.which, self.run, self.paired = which, run, False


class _Line:
    """One line read once: its words, and whether any mark in it holds."""

    def __init__(self, line: str, in_link: bool = False) -> None:
        self.line, self.in_link = line, in_link
        # Text, or a mark that turns out to be plain signs when it finds no pair.
        self.parts: list[str | _Mark] = []
        self.open: dict[str, _Mark] = {}
        self.marked = False
        self._links()
        self._read()

    def words(self) -> str:
        return "".join(
            part if isinstance(part, str) else "" if part.paired else _SIGN[part.which]
            for part in self.parts
        )

    def _escapes(self, at: int) -> bool:
        line = self.line
        return line[at] == "\\" and at + 1 < len(line) and line[at + 1] in _ESCAPED

    def _links(self) -> None:
        line = self.line
        self.closes: list[int] = []
        self.ends: list[int] = []
        # By closing bracket: many opening ones may share one long address.
        self.targets: dict[int, bool] = {}
        if self.in_link or "](" not in line:
            return
        literal: set[int] = set()
        at = 0
        while at < len(line):
            if self._escapes(at):
                at += 1
                literal.add(at)
            at += 1
        self.closes, self.ends = [-1] * len(line), [-1] * len(line)
        close = end = -1
        for at in range(len(line) - 1, -1, -1):
            if line[at] == "]" and at not in literal:
                close = at
            if line[at] == ")":
                end = at
            self.closes[at], self.ends[at] = close, end

    def _link(self, at: int) -> tuple[str, int] | None:
        close = self.closes[at + 1] if at + 1 < len(self.closes) else -1
        if close <= at + 1 or self.line[close + 1 : close + 2] != "(":
            return None
        end = self.ends[close + 2] if close + 2 < len(self.ends) else -1
        if close not in self.targets:
            self.targets[close] = end > 0 and bool(_HREF.fullmatch(self.line[close + 2 : end]))
        if not self.targets[close]:
            return None
        words = self.line[at + 1 : close]
        return (words, end + 1) if _SPACE.sub("", words) else None

    def _mark(self, which: str, run: int, can_close: bool, can_open: bool) -> bool:
        opener = self.open.get(which)
        if opener:
            if not can_close or opener.run == run:
                return False
            opener.paired = self.marked = True
            later = list(self.open)
            for other in later[later.index(which) :]:
                del self.open[other]
            return True
        if not can_open:
            return False
        self.open[which] = _Mark(which, run)
        self.parts.append(self.open[which])
        return True

    def _signs(self, char: str, at: int, end: int) -> None:
        left = end - at
        can_close, can_open = not _blank(self.line, at - 1), not _blank(self.line, end)
        while left > 0:
            if char == "~":
                tries = ["strike"]
            else:
                last = next((m for m in reversed(self.open) if m != "strike"), None)
                tries = ["italic", "bold"] if last == "italic" else ["bold", "italic"]
            for which in tries:
                size = len(_SIGN[which])
                if left >= size and self._mark(which, at, can_close, can_open):
                    left -= size
                    break
            else:
                self.parts.append(char * left)
                return

    def _read(self) -> None:
        line = self.line
        at = 0
        while at < len(line):
            char = line[at]
            found = char in "hH" and not self.in_link and _ADDRESS.match(line, at)
            if found:
                address = _trimmed(found[0])
                self.parts.append(address)
                at += len(address)
            elif self._escapes(at):
                self.parts.append(line[at + 1])
                at += 2
            elif char == "[" and not self.in_link and (link := self._link(at)):
                self.parts.append(_Line(link[0], in_link=True).words())
                self.marked = True
                at = link[1]
            elif char in "*~":
                end = at
                while end < len(line) and line[end] == char:
                    end += 1
                self._signs(char, at, end)
                at = end
            else:
                self.parts.append(char)
                at += 1


def read_marks(markdown: str) -> tuple[str, bool]:
    """The words of a text with marks, and whether it has any; a list keeps its signs."""
    words: list[str] = []
    marked = False
    for line in markdown.split("\n"):
        item = _ITEM.match(line)
        sign = item[0] if item else ""
        read = _Line(line[len(sign) :])
        # As the web app writes it: a number without zeros in front.
        words.append((f"{int(sign[:-2])}. " if sign not in ("", "- ") else sign) + read.words())
        marked = marked or bool(sign) or read.marked
    return "\n".join(words), marked
