"""Nothing tiko asks of a tracker is left out of the support sheets (spec 073)."""

import importlib
import inspect
import pkgutil
import re
from collections.abc import Iterable
from dataclasses import fields
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Protocol

import pytest
from typing_extensions import get_protocol_members, is_protocol

import app.domain
from app.domain.support import No, NotYet, Search, Support, Works
from app.domain.task_changes import NEEDS
from app.domain.tasks import Task

APP = Path(app.domain.__file__).parents[1]
CAPABILITIES = {f.name for f in fields(Support)}

# Every tracker must do it, so the sheet does not ask.
CORE = "core"
# Serves one tracker only: lists for its settings, the status of a demo task.
OWN = "own"

ASSIGNED: dict[str, str | tuple[str, ...]] = {
    "TaskProvider.source_id": CORE,
    "TaskProvider.source_name": CORE,
    "TaskProvider.source_note": CORE,
    "TaskProvider.base_host": CORE,
    "TaskProvider.resolve": CORE,
    "TaskProvider.poll": CORE,
    "TaskProvider.check": CORE,
    "TaskProvider.search": "search",
    "TaskProvider.jql_vocabulary": "search",
    "TaskProvider.jql_values": "search",
    "KnowsRelations.source_id": CORE,
    "KnowsRelations.related": ("children", "links"),
    "KnowsMine.source_id": CORE,
    "KnowsMine.source_name": CORE,
    "KnowsMine.my_tasks": "mine",
    "KnowsFields.source_id": CORE,
    "KnowsFields.base_host": CORE,
    "KnowsFields.short_fields": "fields",
    "KnowsPrefixes.source_id": CORE,
    "KnowsPrefixes.has_prefix": "prefixes",
    "KnowsPrefixes.key_for": "prefixes",
    "FindsByTitle.source_id": CORE,
    "FindsByTitle.find_tasks": "search",
    "WritesTasks.source_id": CORE,
    "WritesTasks.details": ("write_text", "write_status", "write_priority"),
    "WritesTasks.create": "create",
    "WritesTasks.change": tuple(sorted(set(NEEDS.values()))),
    "CalDavSource.lists": OWN,
    "JiraChoices.source_id": CORE,
    "JiraChoices.date_fields": OWN,
    "JiraChoices.link_types": OWN,
    "DemoTasks.set_status": OWN,
    "Task.source": CORE,
    "Task.key": CORE,
    "Task.number": "prefixes",
    "Task.state": CORE,
    "Task.summary": CORE,
    "Task.status_name": CORE,
    "Task.status_category": CORE,
    "Task.type_name": CORE,
    "Task.updated": CORE,
    "Task.url": CORE,
    "Task.fetched_at": CORE,
    # Extra rows of the mini-card: each tracker shows what it has.
    "Task.rows": CORE,
    "Task.assignee_name": "assignee",
    "Task.priority_name": "priority",
    "Task.labels": "labels",
    "Task.start": "start",
    "Task.start_field": "start",
    "Task.due": "due",
    "Task.due_field": "due",
    "Task.fields": "fields",
}


def tracker_methods(modules: Iterable[ModuleType | SimpleNamespace]) -> set[str]:
    """`Protocol.member` of every protocol a tracker implements: those with a `source_id`."""
    found = set()
    for module in modules:
        for cls in vars(module).values():
            if not (inspect.isclass(cls) and is_protocol(cls)):
                continue
            members = get_protocol_members(cls)
            if "source_id" not in members:
                continue
            for base in cls.__mro__[1:]:
                if is_protocol(base):
                    members -= get_protocol_members(base)
            found |= {f"{cls.__name__}.{member}" for member in members}
    return found


def domain_modules() -> list[ModuleType]:
    walked = pkgutil.walk_packages(app.domain.__path__, "app.domain.")
    return [importlib.import_module(m.name) for m in walked if ".test_" not in m.name]


def test_everything_asked_of_a_tracker_is_assigned():
    asked = tracker_methods(domain_modules()) | {f"Task.{name}" for name in Task.model_fields}
    missing = sorted(asked - set(ASSIGNED))
    assert not missing, (
        f"assign {', '.join(missing)} in ASSIGNED of tests/test_support_sheet.py: to a capability"
        " in domain/support.py that every tracker answers, or to the core"
    )
    assert sorted(set(ASSIGNED) - asked) == [], "gone from the code, drop from ASSIGNED"


def test_assignments_and_capabilities_name_each_other():
    used = {
        name
        for value in ASSIGNED.values()
        for name in ((value,) if isinstance(value, str) else value)
    } - {CORE, OWN}
    # `guests` is not asked of a tracker: api/public.py picks the readers a guest gets.
    assert used == CAPABILITIES - {"guests"}


def test_a_new_tracker_protocol_is_seen():
    class Known(Protocol):
        source_id: str

        def read(self) -> None: ...

    class CanWrite(Known, Protocol):
        def set_status(self, key: str) -> None: ...

    class Unrelated(Protocol):
        def save(self) -> None: ...

    module = SimpleNamespace(Known=Known, CanWrite=CanWrite, Unrelated=Unrelated)
    assert tracker_methods([module]) == {"Known.source_id", "Known.read", "CanWrite.set_status"}


ADAPTER_IMPORT = re.compile(r"^\s*(from|import) app\.adapters", re.MULTILINE)


def test_only_ports_lead_to_an_adapter():
    """A method called on a concrete adapter would pass by the assignments above."""
    paths = [p for part in ("api", "domain") for p in (APP / part).rglob("*.py")]
    assert [p.name for p in paths if ADAPTER_IMPORT.search(p.read_text())] == []
    assert ADAPTER_IMPORT.search("from app.adapters.tasks.github import GitHubReader")


ANSWERS = {name: Works() for name in CAPABILITIES} | {"search": Search(by="query")}


def test_a_sheet_answers_everything():
    Support(**ANSWERS)
    for name in CAPABILITIES:
        with pytest.raises(TypeError, match=name):
            Support(**{k: v for k, v in ANSWERS.items() if k != name})


@pytest.mark.parametrize(
    "wrong", [{"due": None}, {"due": True}, {"search": Works()}, {"due": Search(by="query")}]
)
def test_an_answer_is_one_of_the_three(wrong):
    with pytest.raises(TypeError, match=next(iter(wrong))):
        Support(**ANSWERS | wrong)


def test_no_needs_a_reason_and_not_yet_an_issue():
    with pytest.raises(ValueError, match="reason"):
        No(" ")
    with pytest.raises(ValueError, match="issue"):
        NotYet(0)
