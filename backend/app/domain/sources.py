"""Every tracker tiko reads, described once.

A new tracker is an adapter, one `Source` here with its support sheet and one line where
`api/deps.py` builds the providers. Nothing else in `api/` or `domain/` asks which tracker a
key belongs to.
"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlparse

from app.domain.errors import AmbiguousKey, DomainError, InvalidRef, ValidationFailed
from app.domain.ports import KnowsPrefixes, SnapshotRepo, TaskProvider
from app.domain.support import No, NotYet, Search, Support, Works
from app.domain.tasks import (
    CALDAV,
    GITHUB,
    GITHUB_KEY_RE,
    KEY_RE,
    LINEAR,
    LINEAR_KEY_RE,
    OWN,
    TODOIST,
    NotConnected,
    Task,
    github_key,
    github_url,
    linear_key,
    linear_url,
    own_key,
    parse_ref,
    split_ref,
    todoist_key,
    todoist_url,
    valid_todoist_id,
    valid_uid,
)


def _jira_key(key: str) -> bool:
    return bool(KEY_RE.match(key))


def _no_link(key: str, base_url: str | None) -> str:
    return ""


def _jira_link(key: str, base_url: str | None) -> str:
    return f"{base_url}/browse/{key}" if base_url else ""


def _only_read(reason: str) -> dict[str, No]:
    return {
        name: No(reason)
        for name in (
            "create",
            "write_text",
            "write_status",
            "write_dates",
            "write_priority",
            "write_assignee",
            "write_parent",
        )
    }


_READ = _only_read("tiko only reads this tracker.")


@dataclass(frozen=True, kw_only=True)
class Source:
    """No field has a default: a tracker that forgot one would quietly behave like Jira."""

    id: str
    # The tracker's name inside a sentence: "GitHub has no search here".
    name: str
    # Whether a key, as stored on a card, has this tracker's shape.
    valid: Callable[[str], bool]
    # The key in a link or a typed ref that only this tracker uses, read on any instance;
    # None for the instance's own tracker, which takes whatever no other source claims.
    own_ref: Callable[[str], str | None] | None
    # The page a guest may follow for a task they cannot read; `base_url` is the instance's Jira.
    guest_link: Callable[[str, str | None], str]
    # The kind a person's credential for it is stored under, when it needs one.
    credential: str | None
    # For a tracker read with one personal token: the only address the token is sent to.
    token_url: str | None
    # Its name in usage stats; None for a tracker the stats do not count.
    usage: str | None
    # False when the key is an id that means nothing to people, so a preview leaves it out.
    readable_key: bool
    # Its tasks live in tiko's own database: reading them waits for nobody, takes no credential
    # and is never answered from a copy.
    local: bool
    # What tiko does with its tasks.
    support: Support

    @property
    def search_by(self) -> Literal["query", "titles"] | None:
        """How a search reaches it: a query in the tracker's terms, words of the title, or not
        at all."""
        answer = self.support.search
        return answer.by if isinstance(answer, Search) else None

    @property
    def has_prefixes(self) -> bool:
        """Whether its keys start with a project or team key a bare key like `ENG-12` may name."""
        return isinstance(self.support.prefixes, Works)


SOURCES: dict[str, Source] = {
    source.id: source
    for source in (
        Source(
            id="jira",
            name="Jira",
            valid=_jira_key,
            own_ref=None,
            guest_link=_jira_link,
            credential="jira",
            token_url=None,
            usage="jira_dc",
            readable_key=True,
            # Data Center and Cloud: every reader knows only the source, and their answers match.
            local=False,
            support=Support(
                search=Search(by="query"),
                prefixes=Works(),
                assignee=Works(),
                mine=Works(),
                priority=Works(),
                labels=NotYet(493),
                start=Works(
                    "From a field named Start date or Target start, or the one an admin chose."
                ),
                due=Works(),
                children=Works(),
                links=Works(),
                fields=Works(),
                guests=No("Reading Jira takes a personal token, and a guest has none."),
                **_READ,
            ),
        ),
        Source(
            id="demo",
            name="the demo tracker",
            valid=_jira_key,
            own_ref=None,
            guest_link=_no_link,
            credential=None,
            token_url=None,
            usage="demo",
            readable_key=True,
            local=False,
            support=Support(
                search=Search(by="query"),
                prefixes=Works(),
                assignee=Works(),
                mine=Works("The tasks of one made-up person."),
                priority=Works(),
                labels=No("The demo tasks have no labels."),
                start=Works(),
                due=Works(),
                children=Works(),
                links=Works(),
                fields=Works(),
                guests=Works(),
                **_only_read("The demo tasks are made up and stay as they are."),
            ),
        ),
        Source(
            id=CALDAV,
            name="CalDAV",
            valid=valid_uid,
            own_ref=None,
            guest_link=_no_link,
            credential=CALDAV,
            token_url=None,
            usage=None,
            readable_key=False,
            local=False,
            support=Support(
                search=Search(by="titles"),
                prefixes=No("A task's id is long and means nothing to people."),
                assignee=No("Most task apps do not save an assignee."),
                mine=Works("Every open task of the lists you show."),
                priority=Works(),
                labels=Works(),
                start=Works(),
                due=Works(),
                children=NotYet(492),
                links=No("Most task apps save only a task's parent."),
                fields=No("CalDAV has no standard way to define custom fields."),
                guests=No("Reading CalDAV takes a personal account, and a guest has none."),
                **_READ,
            ),
        ),
        Source(
            id=GITHUB,
            name="GitHub",
            valid=lambda key: bool(GITHUB_KEY_RE.match(key)),
            own_ref=github_key,
            guest_link=lambda key, _: github_url(key),
            credential=GITHUB,
            token_url="https://api.github.com",
            usage=GITHUB,
            readable_key=True,
            local=False,
            support=Support(
                search=NotYet(487),
                prefixes=No("A key has no prefix: it names the repository, like owner/repo#12."),
                assignee=Works(),
                mine=Works("Needs a token of your own. Issues and pull requests."),
                priority=NotYet(489),
                labels=Works(),
                start=NotYet(489),
                due=Works("The due date of the milestone."),
                children=NotYet(488),
                links=NotYet(488),
                fields=NotYet(489),
                guests=Works("Only for public repositories."),
                **_READ,
            ),
        ),
        Source(
            id=LINEAR,
            name="Linear",
            valid=lambda key: bool(LINEAR_KEY_RE.match(key)),
            own_ref=linear_key,
            guest_link=lambda key, _: linear_url(key),
            credential=LINEAR,
            token_url="https://api.linear.app",
            usage=LINEAR,
            readable_key=True,
            local=False,
            support=Support(
                search=Search(by="query"),
                prefixes=Works(),
                assignee=Works(),
                mine=Works(),
                priority=Works(),
                labels=Works(),
                start=No("Linear issues have no start date."),
                due=Works(),
                children=Works(),
                links=NotYet(490),
                fields=NotYet(491),
                guests=No("Reading Linear takes a personal key, and a guest has none."),
                **_READ,
            ),
        ),
        Source(
            id=TODOIST,
            name="Todoist",
            valid=valid_todoist_id,
            own_ref=todoist_key,
            guest_link=lambda key, _: todoist_url(key),
            credential=TODOIST,
            token_url="https://api.todoist.com",
            usage=None,
            readable_key=False,
            local=False,
            support=Support(
                search=Search(by="query"),
                prefixes=No("A task's id is long and means nothing to people."),
                assignee=NotYet(500),
                mine=Works("Tasks assigned to you, and all of the projects you do not share."),
                priority=Works(),
                labels=Works(),
                start=Works(
                    "The task's date, when a deadline follows it. A repeating task has no start."
                ),
                due=Works("The deadline; without one, or when the task repeats, its date."),
                children=NotYet(500),
                links=No("Todoist does not link tasks to each other."),
                fields=NotYet(500),
                guests=No("Reading Todoist takes a personal token, and a guest has none."),
                **_READ,
            ),
        ),
        Source(
            id=OWN,
            name="tiko",
            valid=lambda key: own_key(key) is not None,
            own_ref=own_key,
            guest_link=_no_link,
            credential=None,
            token_url=None,
            usage=None,
            readable_key=False,
            local=True,
            support=Support(
                search=Search(by="titles"),
                prefixes=Works("By its number, like TIKO-12."),
                assignee=Works(),
                mine=Works(),
                priority=Works(),
                labels=No("A task in tiko has no labels."),
                start=Works(),
                due=Works(),
                children=Works(),
                links=No("A task in tiko has a parent and no other links."),
                fields=No("A task in tiko has no fields of your own."),
                guests=Works("Without the description."),
                create=Works(),
                write_text=Works(),
                write_status=Works(),
                write_dates=Works(),
                write_priority=Works(),
                write_assignee=Works(),
                write_parent=Works(),
            ),
        ),
    )
}


def valid_key(source: str | None, key: str) -> bool:
    """Whether the key has the shape its tracker uses; a missing source is the instance's."""
    found = SOURCES.get(source or "")
    return found.valid(key) if found else bool(KEY_RE.match(key))


def is_local(source: str) -> bool:
    """Whether its tasks live in tiko's own database."""
    return source in SOURCES and SOURCES[source].local


def readable_key(source: str | None) -> bool:
    found = SOURCES.get(source or "")
    return found.readable_key if found else True


def guest_link(source: str, key: str, base_url: str | None) -> str:
    found = SOURCES.get(source)
    return found.guest_link(key, base_url) if found else ""


PREFIX_RE = re.compile(r"^[A-Z][A-Z0-9_]{0,29}$")


def prefix_choice(prefix: str, source: str) -> tuple[str, str]:
    """A remembered choice as stored: a key prefix and a tracker whose keys have one."""
    prefix = prefix.strip().upper()
    if not PREFIX_RE.match(prefix):
        raise ValidationFailed("prefix: expected a project or team key like ENG")
    found = SOURCES.get(source)
    if found is None or not found.has_prefixes:
        raise ValidationFailed(f"source: {source} has no key prefixes")
    return prefix, source


def credential_kinds() -> list[str]:
    return [s.credential for s in SOURCES.values() if s.credential]


def token_source(source_id: str) -> Source:
    """A tracker a person reads with one token of their own; any other id is a mistake."""
    found = SOURCES.get(source_id)
    if found is None or found.token_url is None:
        raise ValidationFailed(f"source: {source_id} takes no token here")
    return found


def jira_not_connected(base_url: str | None, reason: DomainError) -> NotConnected:
    """Jira while the person has no usable token: cards keep their key and link to the site."""
    return NotConnected(
        "jira",
        "Jira Data Center",
        reason,
        lambda key: _jira_link(key, base_url),
        urlparse(base_url or "").hostname or "",
    )


_EXPLICIT = re.compile(r"([a-z][a-z0-9_]{0,39}):(?!//)(.+)")


def route_ref(
    ref: str,
    providers: dict[str, TaskProvider],
    default_source: str,
    chosen: Callable[[str], str | None] | None = None,
    source: str | None = None,
) -> tuple[str, str]:
    """The tracker and the key a typed ref or a link names: a link or key only one tracker
    uses goes to it on any instance; a bare key to the tracker that knows its prefix, or the
    one the person chose; everything else to the instance's tracker."""
    if source is None and (explicit := _EXPLICIT.fullmatch(ref.strip())):
        # `tiko:TIKO-1`, as the question about a bare key words it.
        named, key = explicit.groups()
        if named in providers and named in SOURCES:
            if SOURCES[named].valid(key):
                return named, key
            ref, source = key, named
    if source is not None:
        return _named(ref, source, providers, default_source)
    for found in SOURCES.values():
        if found.own_ref and found.id in providers and (key := found.own_ref(ref)):
            return found.id, key
    if default_source not in providers:
        raise InvalidRef(f"This tiko does not read {default_source}.")
    if claim := _by_prefix(ref, providers, default_source, chosen):
        return claim
    return default_source, parse_ref(ref, providers[default_source].base_host)


def _named(
    ref: str, source: str, providers: dict[str, TaskProvider], default_source: str
) -> tuple[str, str]:
    """A ref sent with the tracker it belongs to, as after the prefix dialog."""
    provider = providers.get(source)
    if provider is None:
        raise InvalidRef(f"This tiko does not read {source}.")
    found = SOURCES.get(source)
    if found and found.own_ref and (key := found.own_ref(ref)):
        return source, key
    if source == default_source:
        return source, parse_ref(ref, provider.base_host)
    identifier = ref.strip().upper()
    if isinstance(provider, KnowsPrefixes) and KEY_RE.match(identifier):
        return source, provider.key_for(identifier)
    raise InvalidRef(f"{ref} is not a {found.name if found else source} task.")


def _by_prefix(
    ref: str,
    providers: dict[str, TaskProvider],
    default_source: str,
    chosen: Callable[[str], str | None] | None,
) -> tuple[str, str] | None:
    """The tracker of a bare key like `ENG-12` when a tracker besides the instance's knows the
    prefix; None leaves it to the instance's tracker, with no question asked of any."""
    identifier = ref.strip().upper()
    if not KEY_RE.match(identifier):
        return None
    prefix = identifier.rpartition("-")[0]
    # Only trackers a person connects with a credential of their own, and tiko's own tasks, claim
    # a bare key from the instance's tracker; the demo tasks every request can read never do. Such
    # a tracker that cannot be asked claims nothing: while Linear is down a question on every Jira
    # key would stop everyone, and `linear:ENG-12` still reaches it.
    known = [
        p
        for sid, p in providers.items()
        if sid != default_source
        and sid in SOURCES
        and (SOURCES[sid].credential or SOURCES[sid].local)
        and isinstance(p, KnowsPrefixes)
        and p.has_prefix(prefix)
    ]
    if not known:
        return None
    default = providers[default_source]
    # A tracker that could not be asked may still know the prefix, so it stays a choice.
    default_knows = default.has_prefix(prefix) if isinstance(default, KnowsPrefixes) else False
    claims: dict[str, KnowsPrefixes] = {p.source_id: p for p in known}
    if default_knows is not False and isinstance(default, KnowsPrefixes):
        claims = {default_source: default, **claims}
    pick = next(iter(claims)) if len(claims) == 1 else (chosen(prefix) if chosen else None)
    if pick in claims:
        return pick, claims[pick].key_for(identifier)
    names = " and ".join(SOURCES[s].name if s in SOURCES else s for s in claims)
    # The short form: `linear:ENG-12` takes the person's own workspace, with no request here.
    refs = " or ".join(f"{s}:{identifier}" for s in claims)
    raise AmbiguousKey(f"{prefix} is known to {names}: write {refs}.", prefix, list(claims))


class CurrentSnapshots:
    """A person's snapshots, where a task of tiko's own database is read from it: a copy would
    show others what it was. A copy is kept only of a task this workspace does not have, as on a
    board from another tiko: what the file said of it is all there is."""

    def __init__(self, kept: SnapshotRepo, local: dict[str, TaskProvider]) -> None:
        self._kept = kept
        self._local = local
        # Asked for and not in the database; only these may have a copy.
        self._missing: set[str] = set()

    def scoped(self, owner: str) -> "CurrentSnapshots":
        return CurrentSnapshots(self._kept.scoped(owner), self._local)

    def get_many(self, refs: list[str]) -> dict[str, Task]:
        keys: dict[str, list[str]] = {}
        others = []
        for ref in refs:
            source, key = split_ref(ref)
            if source in self._local:
                keys.setdefault(source, []).append(key)
            else:
                others.append(ref)
        found = self._kept.get_many(others)
        for source, asked in keys.items():
            read = self._local[source].poll(asked)
            found |= {task.ref: task for task in read}
            self._missing |= {task.ref for task in read if task.state == "not_found"}
        copies = self._kept.get_many([ref for ref in found if ref in self._missing])
        return found | {
            ref: copy.model_copy(update={"state": "not_found"}) for ref, copy in copies.items()
        }

    def put_many(self, tasks: list[Task]) -> None:
        self._kept.put_many(
            [
                task
                for task in tasks
                if task.source not in self._local or (task.ref in self._missing and task.summary)
            ]
        )

    def forget(self, source: str) -> None:
        self._kept.forget(source)


def resolve_task(
    ref: str,
    providers: dict[str, TaskProvider],
    default_source: str,
    snapshots: SnapshotRepo,
    chosen: Callable[[str], str | None] | None = None,
    source: str | None = None,
) -> Task:
    source, key = route_ref(ref, providers, default_source, chosen, source)
    task = providers[source].resolve(key)
    snapshots.put_many([task])
    return task
