import json
import secrets
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import TYPE_CHECKING, Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    model_validator,
)

from app.domain.errors import Conflict, NotFound, ValidationFailed
from app.domain.ports import (
    PlanningFieldRepo,
    PlanningPeopleRepo,
    PlanningStageRepo,
    PlanningTypeRepo,
    PlanningViewRepo,
    SettingsRepo,
)

if TYPE_CHECKING:
    from app.domain.people_sync import Counts, PeopleDelivery, PeoplePlan
    from app.domain.tasks import TrackerField

ENABLED_KEY = "planning_enabled"
DAYS_OFF_KEY = "planning_days_off"
# Set by every change of the lists: a demo keeps a visitor who made one.
TOUCHED_KEY = "planning_touched"

Hue = Literal[25, 60, 75, 150, 200, 250, 300, 340]
TypeName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
FieldName = TypeName
PersonName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Team = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Teams = Annotated[list[Team], Field(max_length=10)]
Source = Literal["manual", "tracker"]
FieldType = Literal["text", "number", "list"]
# No comma: options are typed as one comma-separated line.
Option = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40, pattern=r"^[^,]+$")
]
Options = Annotated[list[Option], Field(max_length=50)]

MAX_OFF = 100
MAX_FIELDS = 50
# Tracker fields a source reads with every task, per site (spec 061).
MAX_TRACKER_FIELDS = 20
MAX_VIEWS = 100
MAX_DAYS_OFF = 400
MAX_WEEKS = 26
# Mirror MAX_FILTERS and MAX_FILTER_VALUES in modules/gantt.py: a view is a Gantt's filters.
MAX_FILTERS = 20
MAX_FILTER_VALUES = 20
FilterKey = Annotated[str, Field(min_length=1, max_length=40)]
FilterValue = Annotated[str, Field(min_length=1, max_length=100)]
FilterValues = Annotated[list[FilterValue], Field(min_length=1, max_length=MAX_FILTER_VALUES)]
Filters = Annotated[dict[FilterKey, FilterValues], Field(max_length=MAX_FILTERS)]

DEFAULT_TYPES: tuple[tuple[str, Hue], ...] = (
    ("Discovery", 75),
    ("Design", 150),
    ("Build", 250),
    ("Review", 300),
    ("On hold", 25),
)


class StageType(BaseModel):
    id: str
    name: str
    hue: Hue
    archived: bool = False


class TimeOff(BaseModel):
    """Days a person is away; a reason is never kept, it could be health data."""

    id: str
    start: date
    end: date


class PlanningPerson(BaseModel):
    id: str
    name: str
    teams: list[str] = []
    source: Source
    archived: bool = False
    off: list[TimeOff] = []
    # The name of the webhook that owns name and teams (spec 060); None for hand-kept people.
    from_hook: str | None = None
    # The sender's stable id and the owning webhook: stored, never sent to anyone.
    key: str | None = Field(default=None, exclude=True)
    hook_id: str | None = Field(default=None, exclude=True)


class PlanningField(BaseModel):
    """A column a Gantt can show; Priority, Size and Team are seeded and ordinary (spec 061)."""

    id: str
    name: str
    archived: bool = False
    # `own`: values typed in tiko; `tracker`: read from a task source (spec 061).
    kind: Literal["own", "tracker"] = "own"
    # Set when the field is made and never changed; older fields are text. A tracker field
    # keeps the tracker's type, such as `option` or `user`.
    type: str = "text"
    # The choices of a list field, in their order.
    options: list[str] = []
    # A tracker field's task source, that source's site host and the tracker's field id.
    source: str | None = None
    site: str | None = None
    tracker_field: str | None = None


class SavedView(BaseModel):
    """A named set of Gantt filters: field id or `person` to the values that match."""

    id: str
    name: str
    filters: dict[str, list[str]]


class PlanningView(BaseModel):
    enabled: bool
    types: list[StageType] = []
    people: list[PlanningPerson] = []
    fields: list[PlanningField] = []
    views: list[SavedView] = []
    daysOff: list[date] = []  # noqa: N815 - mirrors the contract


class IndexedStage(BaseModel):
    """A person's stage as the index keeps it: enough to list it without opening the board."""

    board: str
    board_name: str
    row: str
    type: str
    start: date
    end: date


class WorkloadWeek(BaseModel):
    start: date
    stages: int
    overlap: bool
    off: bool


class WorkloadStage(BaseModel):
    """A stage on a board the reader cannot open keeps only its dates."""

    board: str | None
    boardName: str | None  # noqa: N815 - mirrors the contract
    row: str | None
    type: str | None
    start: date
    end: date


class Workload(BaseModel):
    weeks: list[WorkloadWeek]
    stages: list[WorkloadStage]


class BoardPlanning(BaseModel):
    """The types and people a board's Gantts use, for a guest who cannot read the directory."""

    types: list[StageType]
    people: list[PlanningPerson]
    fields: list[PlanningField]
    daysOff: list[date] = []  # noqa: N815 - mirrors the contract


class PlanningChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool


class TypeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: TypeName
    hue: Hue


class TypeChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: TypeName | None = None
    hue: Hue | None = None
    archived: bool | None = None


class PersonIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: PersonName
    teams: Teams = []
    source: Source = "manual"


class PersonChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: PersonName | None = None
    teams: Teams | None = None
    archived: bool | None = None


class TimeOffIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: date
    end: date

    @model_validator(mode="after")
    def _ordered(self) -> "TimeOffIn":
        if self.end < self.start:
            raise ValueError("Time off cannot end before it starts.")
        return self


def _distinct(options: list[str]) -> list[str]:
    seen: set[str] = set()
    for option in options:
        if option.casefold() in seen:
            raise ValueError(f"The option {option} is there twice.")
        seen.add(option.casefold())
    return options


def _free_name(name: str, taken: set[str], label: str) -> str:
    """The name, or the name with a label and then a number added until no field has it."""
    if name.casefold() not in taken:
        return name
    for n in range(1, 100):
        tail = f" ({label})" if n == 1 else f" ({label} {n})"
        candidate = f"{name[: 40 - len(tail)]}{tail}"
        if candidate.casefold() not in taken:
            return candidate
    return name


class FieldIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: FieldName
    type: FieldType = "text"
    options: Options = []

    @model_validator(mode="after")
    def _options(self) -> "FieldIn":
        if self.type == "list" and not self.options:
            raise ValueError("A list field needs at least one option.")
        if self.type != "list" and self.options:
            raise ValueError("Only a list field has options.")
        _distinct(self.options)
        return self


class FieldChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: FieldName | None = None
    archived: bool | None = None
    # A list field's choices as a whole; cells keep a removed one as text.
    options: Options | None = None

    @model_validator(mode="after")
    def _options(self) -> "FieldChange":
        if self.options is not None:
            if not self.options:
                raise ValueError("A list field needs at least one option.")
            _distinct(self.options)
        return self


class ViewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: FieldName
    filters: Filters


class DaysOff(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dates: Annotated[list[date], Field(max_length=MAX_DAYS_OFF)]


@dataclass
class Adopted:
    """Ids from another instance to the ones they matched here, and what was added or not."""

    types: dict[str, str] = field(default_factory=dict)
    people: dict[str, str] = field(default_factory=dict)
    fields: dict[str, str] = field(default_factory=dict)
    added: list[str] = field(default_factory=list)
    # Fields that found no match and no room.
    full: list[str] = field(default_factory=list)
    # People whose time off did not all fit.
    off_full: list[str] = field(default_factory=list)


class Planning:
    """Planning mode: the instance switch and what every Gantt on the instance shares."""

    def __init__(
        self,
        settings: SettingsRepo,
        types: PlanningTypeRepo,
        people: PlanningPeopleRepo,
        fields: PlanningFieldRepo,
        views: PlanningViewRepo,
        stages: PlanningStageRepo,
        on_change: Callable[[], None] = lambda: None,
        new_id: Callable[[], str] = lambda: secrets.token_hex(6),
    ) -> None:
        self._settings = settings
        self._types = types
        self._people = people
        self._fields = fields
        self._views = views
        self._stages = stages
        # Told after every write, so open Gantts reread the lists.
        self._on_change = on_change
        self._new_id = new_id

    def enabled(self) -> bool:
        return self._settings.get_all().get(ENABLED_KEY) == "1"

    def view(self) -> PlanningView:
        if not self.enabled():
            return PlanningView(enabled=False)
        return PlanningView(
            enabled=True,
            types=self._types.all(),
            people=self._people.all(),
            fields=self._fields.all(),
            views=self._views.all(),
            daysOff=self._days_off(),
        )

    def for_board(
        self,
        type_ids: set[str],
        person_ids: set[str],
        field_ids: set[str],
        ranges: tuple[tuple[date, date], ...] = (),
    ) -> BoardPlanning | None:
        if not self.enabled():
            return None
        return BoardPlanning(
            types=[t for t in self._types.all() if t.id in type_ids],
            people=[p for p in self._people.all() if p.id in person_ids],
            fields=[f for f in self._fields.all() if f.id in field_ids],
            daysOff=[d for d in self._days_off() if any(s <= d <= e for s, e in ranges)],
        )

    def set_enabled(self, on: bool) -> PlanningView:
        # The library starts with neutral defaults the first time; a team renames them.
        if on and not self._types.all():
            for name, hue in DEFAULT_TYPES:
                self._types.add(StageType(id=self._new_id(), name=name, hue=hue))
        self._settings.set_many({ENABLED_KEY: "1" if on else None})
        self._changed()
        return self.view()

    def write_sample(self, types: list[StageType], people: list[PlanningPerson]) -> None:
        """Turns Planning on with these lists, in a workspace that has none yet."""
        for stage_type in types:
            self._types.add(stage_type)
        for person in people:
            self._people.add(person)
            for off in person.off:
                self._people.add_off(person.id, off, MAX_OFF)
        # A new workspace: nobody has a board open there to tell.
        self._settings.set_many({ENABLED_KEY: "1"})

    def adopt(
        self,
        types: list[StageType],
        people: list[PlanningPerson],
        fields: list[PlanningField],
        sites: frozenset[tuple[str, str]] = frozenset(),
    ) -> "Adopted":
        """Takes lists from another instance: each is matched here by name, the missing ones
        are added. Nothing here changes, except a known person gains time off that does not
        overlap theirs. Entries a person could not have typed here are skipped."""
        self._require_enabled()
        out = Adopted()
        mine_types = {t.name.casefold(): t for t in self._types.all() if not t.archived}
        for t in types:
            try:
                body = TypeIn(name=t.name, hue=t.hue)
            except ValidationError:
                continue
            found = mine_types.get(body.name.casefold())
            if found is None:
                found = StageType(id=self._new_id(), name=body.name, hue=body.hue)
                self._types.add(found)
                mine_types[found.name.casefold()] = found
                out.added.append(found.name)
            out.types[t.id] = found.id
        mine_people = {p.name.casefold(): p for p in self._people.all() if not p.archived}
        # Time off each person holds, as added so far: two people of one name meet here.
        held: dict[str, list[TimeOff]] = {}
        for p in people:
            try:
                body = PersonIn(name=p.name, teams=p.teams, source=p.source)
            except ValidationError:
                continue
            found = mine_people.get(body.name.casefold())
            if found is None:
                found = PlanningPerson(id=self._new_id(), **body.model_dump())
                found.teams = _unique(found.teams)
                self._people.add(found)
                mine_people[found.name.casefold()] = found
                out.added.append(found.name)
            have = held.setdefault(found.id, list(found.off))
            for off in p.off:
                if off.end < off.start or any(
                    off.start <= o.end and o.start <= off.end for o in have
                ):
                    continue
                kept = TimeOff(id=self._new_id(), start=off.start, end=off.end)
                if not self._people.add_off(found.id, kept, MAX_OFF):
                    out.off_full.append(found.name)
                    break
                have.append(kept)
            out.people[p.id] = found.id
        mine_fields = {
            f.name.casefold(): f for f in self._fields.all() if not f.archived and f.kind == "own"
        }
        for f in fields:
            if f.kind == "tracker":
                found = self._adopt_tracker(f, sites, out)
                if found is not None:
                    out.fields[f.id] = found.id
                continue
            try:
                body = FieldIn(name=f.name, type=f.type, options=f.options)
            except ValidationError:
                continue
            found = mine_fields.get(body.name.casefold())
            if found is None:
                found = PlanningField(id=self._new_id(), **body.model_dump())
                if not self._fields.add(found, MAX_FIELDS):
                    out.full.append(f.name)
                    continue
                mine_fields[found.name.casefold()] = found
                out.added.append(found.name)
            out.fields[f.id] = found.id
        self._changed()
        return out

    def add_type(self, body: TypeIn) -> StageType:
        self._require_enabled()
        self._check_name(body.name, None)
        stage_type = StageType(id=self._new_id(), name=body.name, hue=body.hue)
        self._types.add(stage_type)
        self._changed()
        return stage_type

    def change_type(self, type_id: str, body: TypeChange) -> StageType:
        self._require_enabled()
        current = next((t for t in self._types.all() if t.id == type_id), None)
        if current is None:
            raise NotFound("No such stage type.")
        changed = current.model_copy(update=body.model_dump(exclude_none=True))
        if not changed.archived:
            self._check_name(changed.name, type_id)
        self._types.update(changed)
        self._changed()
        return changed

    def add_person(self, body: PersonIn) -> PlanningPerson:
        self._require_enabled()
        person = PlanningPerson(id=self._new_id(), **body.model_dump())
        person.teams = _unique(person.teams)
        self._people.add(person)
        self._changed()
        return person

    def change_person(self, person_id: str, body: PersonChange) -> PlanningPerson:
        self._require_enabled()
        current = self._person(person_id)
        if current.hook_id is None:
            changed = self._edit(current, body)
            if self._people.update(changed):
                self._changed()
                return changed
            # A delivery claimed the person since the read.
            current = self._person(person_id)
        changed = self._edit(current, body)
        # A webhook owns name and teams (spec 060); archiving stays a hand edit.
        if (changed.name, changed.teams) != (current.name, _unique(current.teams)):
            raise Conflict(
                f"{current.name} comes from the webhook {current.from_hook}: change the"
                " name and teams where it sends them from."
            )
        self._people.set_archived(person_id, changed.archived)
        self._changed()
        return changed

    @staticmethod
    def _edit(current: PlanningPerson, body: PersonChange) -> PlanningPerson:
        changed = current.model_copy(update=body.model_dump(exclude_none=True))
        changed.teams = _unique(changed.teams)
        return changed

    def sync_people(self, delivery: "PeopleDelivery", hook_id: str) -> "Counts":
        """A webhook's delivery, all or nothing; open Gantts hear once, and only of a change."""
        return self.import_people(delivery, hook_id).counts

    def import_people(
        self, delivery: "PeopleDelivery", hook_id: str | None = None, dry: bool = False
    ) -> "PeoplePlan":
        """A webhook's delivery, or an import by hand without one; a dry run only plans."""
        from app.domain.people_sync import plan_people

        if not self.enabled():
            raise Conflict("Planning is off in this workspace.")
        planned = self._people.sync(
            lambda current: plan_people(current, delivery, hook_id, self._new_id), write=not dry
        )
        if not dry and (planned.added or planned.changed):
            self._changed()
        return planned

    def add_off(self, person_id: str, body: TimeOffIn) -> PlanningPerson:
        self._require_enabled()
        self._person(person_id)
        off = TimeOff(id=self._new_id(), **body.model_dump())
        if not self._people.add_off(person_id, off, MAX_OFF):
            raise ValidationFailed(f"A person can have up to {MAX_OFF} time off ranges.")
        self._changed()
        return self._person(person_id)

    def remove_off(self, person_id: str, off_id: str) -> PlanningPerson:
        self._require_enabled()
        if not any(o.id == off_id for o in self._person(person_id).off):
            raise NotFound("No such time off.")
        self._people.remove_off(person_id, off_id)
        self._changed()
        return self._person(person_id)

    def add_field(self, body: FieldIn) -> PlanningField:
        self._require_enabled()
        self._check_field_name(body.name, None)
        field = PlanningField(id=self._new_id(), **body.model_dump())
        if not self._fields.add(field, MAX_FIELDS):
            raise ValidationFailed(f"Planning can have up to {MAX_FIELDS} active fields.")
        self._changed()
        return field

    def _adopt_tracker(
        self, f: PlanningField, sites: frozenset[tuple[str, str]], out: "Adopted"
    ) -> PlanningField | None:
        """The same tracker field when this workspace has it, else a new one on a source this
        instance reads, else a text field: an imported column never shows another field's values."""
        same = (f.source, f.site, f.tracker_field)
        for mine in self._fields.all():
            if not mine.archived and (mine.source, mine.site, mine.tracker_field) == same:
                return mine
        taken = {m.name.casefold() for m in self._fields.all() if not m.archived}
        name = f.name[:40].strip()
        if not name:
            return None
        name = _free_name(name, taken, "2")
        readable = (
            f.source is not None
            and f.site is not None
            and (f.source, f.site) in sites
            and not self._tracker_full(f.source, f.site)
        )
        field = (
            f.model_copy(update={"id": self._new_id(), "name": name, "archived": False})
            if readable and f.tracker_field
            else PlanningField(id=self._new_id(), name=name)
        )
        if not self._fields.add(field, MAX_FIELDS):
            out.full.append(f.name)
            return None
        out.added.append(name)
        return field

    def add_tracker_field(
        self, found: "TrackerField", source: str, label: str, site: str
    ) -> PlanningField:
        """A column read from a tracker; its name gets the source's when the plain one is taken."""
        self._require_enabled()
        fields = self._fields.all()
        same = [
            f
            for f in fields
            if not f.archived and f.kind == "tracker" and (f.source, f.site) == (source, site)
        ]
        if any(f.tracker_field == found.id for f in same):
            raise ValidationFailed(f"{found.name} is already a field.")
        if len(same) >= MAX_TRACKER_FIELDS:
            raise ValidationFailed(
                f"A tracker gives at most {MAX_TRACKER_FIELDS} fields: archive one first."
            )
        name = _free_name(
            found.name[:40].strip() or found.id,
            {f.name.casefold() for f in fields if not f.archived},
            label,
        )
        field = PlanningField(
            id=self._new_id(),
            name=name,
            kind="tracker",
            type=found.type,
            source=source,
            site=site,
            tracker_field=found.id,
        )
        if not self._fields.add(field, MAX_FIELDS):
            raise ValidationFailed(f"Planning can have up to {MAX_FIELDS} active fields.")
        self._changed()
        return field

    def _tracker_full(self, source: str | None, site: str | None) -> bool:
        active = [
            f
            for f in self._fields.all()
            if f.kind == "tracker" and not f.archived and (f.source, f.site) == (source, site)
        ]
        return len(active) >= MAX_TRACKER_FIELDS

    def tracker_fields(self, source: str, site: str) -> list[str]:
        """The tracker's field ids a source reads with every task on this site."""
        if not self.enabled():
            return []
        return [
            f.tracker_field
            for f in self._fields.all()
            if f.kind == "tracker"
            and not f.archived
            and (f.source, f.site) == (source, site)
            and f.tracker_field
        ][:MAX_TRACKER_FIELDS]

    def change_field(self, field_id: str, body: FieldChange) -> PlanningField:
        self._require_enabled()
        current = next((f for f in self._fields.all() if f.id == field_id), None)
        if current is None:
            raise NotFound("No such field.")
        if body.options is not None and (current.kind, current.type) != ("own", "list"):
            raise ValidationFailed(f"{current.name} is not a list field, so it has no options.")
        changed = current.model_copy(update=body.model_dump(exclude_none=True))
        if not changed.archived:
            self._check_field_name(changed.name, field_id)
        if current.archived and not changed.archived:
            if changed.kind == "tracker" and self._tracker_full(changed.source, changed.site):
                raise ValidationFailed(
                    f"A tracker gives at most {MAX_TRACKER_FIELDS} fields: archive one first."
                )
            if not self._fields.restore(changed, MAX_FIELDS):
                raise ValidationFailed(
                    f"Planning can have up to {MAX_FIELDS} active fields: archive one first."
                )
        else:
            # Only what the request names is written: a rename never puts back old options.
            self._fields.update(changed, options=body.options is not None)
        self._changed()
        return changed

    def add_view(self, body: ViewIn) -> SavedView:
        self._require_enabled()
        if body.name.casefold() in {v.name.casefold() for v in self._views.all()}:
            raise ValidationFailed(f"A view named {body.name} already exists.")
        view = SavedView(id=self._new_id(), name=body.name, filters=body.filters)
        if not self._views.add(view, MAX_VIEWS):
            if body.name.casefold() in {v.name.casefold() for v in self._views.all()}:
                raise ValidationFailed(f"A view named {body.name} already exists.")
            raise ValidationFailed(f"Planning can have up to {MAX_VIEWS} views.")
        self._changed()
        return view

    def remove_view(self, view_id: str) -> None:
        self._require_enabled()
        if not self._views.remove(view_id):
            raise NotFound("No such view.")
        self._changed()

    def set_days_off(self, body: DaysOff) -> DaysOff:
        self._require_enabled()
        dates = sorted(set(body.dates))
        self._settings.set_many({DAYS_OFF_KEY: json.dumps([d.isoformat() for d in dates])})
        self._changed()
        return DaysOff(dates=dates)

    def workload(
        self,
        person_id: str,
        start: date,
        weeks: int,
        can_open: Callable[[str], bool],
        only_open: bool = False,
    ) -> Workload:
        """Weeks from the Monday of `start`: stages per week, overlaps on working days, time off.
        `only_open` leaves out stages on boards the reader cannot open instead of hiding them."""
        self._require_enabled()
        person = self._person(person_id)
        first = start - timedelta(days=start.weekday())
        last = first + timedelta(days=7 * weeks - 1)
        stages = [
            s for s in self._stages.for_person(person_id) if s.start <= last and s.end >= first
        ]
        if only_open:
            stages = [s for s in stages if can_open(s.board)]
        days_off = set(self._days_off())
        away = [(o.start, o.end) for o in person.off]
        out: list[WorkloadWeek] = []
        for week in range(weeks):
            monday = first + timedelta(days=7 * week)
            sunday = monday + timedelta(days=6)
            working = [
                d for d in (monday + timedelta(days=i) for i in range(5)) if d not in days_off
            ]
            out.append(
                WorkloadWeek(
                    start=monday,
                    stages=sum(1 for s in stages if s.start <= sunday and s.end >= monday),
                    overlap=any(
                        sum(1 for s in stages if s.start <= d <= s.end) > 1 for d in working
                    ),
                    off=any(a <= d <= b for d in working for a, b in away),
                )
            )
        opens: dict[str, bool] = {}
        listed = []
        for s in stages:
            if s.board not in opens:
                opens[s.board] = can_open(s.board)
            shown = opens[s.board]
            listed.append(
                WorkloadStage(
                    board=s.board if shown else None,
                    boardName=s.board_name if shown else None,
                    row=s.row if shown else None,
                    type=s.type if shown else None,
                    start=s.start,
                    end=s.end,
                )
            )
        return Workload(weeks=out, stages=listed)

    def boards_of(self, person_id: str) -> set[str]:
        """Boards where the person has a stage, whenever it is."""
        return {s.board for s in self._stages.for_person(person_id)}

    def _changed(self) -> None:
        self._settings.set_many({TOUCHED_KEY: "1"})
        self._on_change()

    def _days_off(self) -> list[date]:
        stored = self._settings.get_all().get(DAYS_OFF_KEY)
        return [date.fromisoformat(d) for d in json.loads(stored)] if stored else []

    def _check_field_name(self, name: str, own_id: str | None) -> None:
        taken = {f.name.casefold() for f in self._fields.all() if not f.archived and f.id != own_id}
        if name.casefold() in taken:
            raise ValidationFailed(f"A field named {name} already exists.")

    def _person(self, person_id: str) -> PlanningPerson:
        person = next((p for p in self._people.all() if p.id == person_id), None)
        if person is None:
            raise NotFound("No such person.")
        return person

    def _require_enabled(self) -> None:
        if not self.enabled():
            raise ValidationFailed("Planning is off.")

    def _check_name(self, name: str, own_id: str | None) -> None:
        taken = {t.name.casefold() for t in self._types.all() if not t.archived and t.id != own_id}
        if name.casefold() in taken:
            raise ValidationFailed(f"A stage type named {name} already exists.")


def _unique(teams: list[str]) -> list[str]:
    seen: dict[str, str] = {}
    for team in teams:
        seen.setdefault(team.casefold(), team)
    return list(seen.values())
