"""People and teams from a webhook (spec 060): a delivery planned against the People list."""

from collections import Counter
from collections.abc import Callable
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.domain.planning import PersonName, PlanningPerson, Teams

MAX_DELIVERY = 2000
MAX_PEOPLE = 5000
Key = Annotated[str, StringConstraints(min_length=1, max_length=200)]


class SentPerson(BaseModel):
    name: PersonName
    key: Key | None = None
    teams: Teams = []


class PeopleDelivery(BaseModel):
    people: list[SentPerson] = Field(max_length=MAX_DELIVERY)
    # `archive`: this webhook's people left out are archived; `keep`: they stay as they are.
    missing: Literal["archive", "keep"] = "archive"


class Counts(BaseModel):
    added: int = 0
    changed: int = 0
    archived: int = 0
    unarchived: int = 0
    owned_elsewhere: int = 0


class PeoplePlan(BaseModel):
    added: list[PlanningPerson] = []
    changed: list[PlanningPerson] = []
    counts: Counts = Counts()


class DeliveryRefused(Exception):
    """A delivery that applies nothing; the reason names places, never people."""


def _unique(teams: list[str]) -> list[str]:
    return list(dict.fromkeys(teams))


def plan_people(
    current: list[PlanningPerson],
    delivery: PeopleDelivery,
    hook_id: str | None,
    new_id: Callable[[], str],
) -> PeoplePlan:
    """What a delivery changes: matched by key, else by name among keyless people (this
    webhook's own first, then hand-kept ones), never by guessing between two. Without a
    webhook it is an import by hand: hand-kept people only, and those stay hand-kept."""
    sent_keys: set[str] = set()
    for index, sent in enumerate(delivery.people):
        if sent.key is not None and sent.key in sent_keys:
            raise DeliveryRefused(f"people[{index}].key: the same key twice in one delivery")
        if sent.key is not None:
            sent_keys.add(sent.key)
    names = Counter(p.name.casefold() for p in delivery.people if p.key is None)
    by_key = {p.key: p for p in current if p.key is not None}
    keyless = [p for p in current if p.key is None]
    out = PeoplePlan()
    seen: set[str] = set()

    def theirs(name: str) -> PlanningPerson | None:
        """Another webhook's person with the name, with a key or not: theirs, not a second one."""
        found = [
            p for p in current if p.name.casefold() == name and p.hook_id not in (None, hook_id)
        ]
        return found[0] if found else None

    def by_name(name: str) -> PlanningPerson | None:
        named = [p for p in keyless if p.name.casefold() == name]
        for owner in dict.fromkeys((hook_id, None)):
            found = [p for p in named if p.hook_id == owner]
            if len(found) == 1 and found[0].id not in seen:
                return found[0]
            if found:
                return None
        return theirs(name)

    for sent in delivery.people:
        teams = _unique(sent.teams)
        if sent.key is not None:
            match = by_key.get(sent.key)
        elif names[sent.name.casefold()] == 1:
            match = by_name(sent.name.casefold())
        else:
            # The name twice in one table matches nobody of ours, yet stays another's.
            match = theirs(sent.name.casefold())
        if match is not None and match.hook_id is not None and match.hook_id != hook_id:
            out.counts.owned_elsewhere += 1
            continue
        if match is None:
            out.added.append(
                PlanningPerson(
                    id=new_id(),
                    name=sent.name,
                    teams=teams,
                    source="manual",
                    key=sent.key,
                    hook_id=hook_id,
                )
            )
            continue
        seen.add(match.id)
        was_archived = match.archived
        changed = match.model_copy(
            update={"name": sent.name, "teams": teams, "archived": False, "hook_id": hook_id}
        )
        if was_archived:
            out.counts.unarchived += 1
        if (match.name, match.teams, match.hook_id) != (sent.name, teams, hook_id):
            out.counts.changed += 1
        if changed != match:
            out.changed.append(changed)
    if delivery.missing == "archive":
        for person in current:
            # An import by hand archives only people typed by hand, never a tracker's.
            mine = person.hook_id == hook_id and (hook_id or person.source == "manual")
            if mine and person.id not in seen and not person.archived:
                out.changed.append(person.model_copy(update={"archived": True}))
                out.counts.archived += 1
    out.counts.added = len(out.added)
    if len(current) + len(out.added) > MAX_PEOPLE:
        raise DeliveryRefused(f"people: a workspace holds at most {MAX_PEOPLE} people")
    return out
