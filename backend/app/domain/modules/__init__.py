import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ValidationError

from app.domain.modules import calendar, gantt

MAX_CONTENT_BYTES = 256 * 1024
# A whole plan still fits one live message under its 1 MB limit when it is pasted or brought
# back by undo (spec 063); mirrors MAX_PLAN_BYTES in frontend/src/modules/gantt/size.ts.
GANTT_BYTES = 768 * 1024
KIND_PATTERN = r"^[a-z][a-z0-9_]{0,39}$"


@dataclass(frozen=True)
class ModuleKind:
    content: type[BaseModel]
    # Each task as its source, None when the row does not name one, and its key.
    keys: Callable[[Any], set[tuple[str | None, str]]]
    max_bytes: int = MAX_CONTENT_BYTES


MODULES: dict[str, ModuleKind] = {
    "gantt": ModuleKind(gantt.GanttContent, gantt.task_keys, GANTT_BYTES),
    "calendar": ModuleKind(calendar.CalendarContent, calendar.task_keys),
}


def validate_module(kind: str, content: dict[str, Any]) -> dict[str, Any]:
    """Normalized content of a known kind; unknown kinds pass through so newer boards survive."""
    module = MODULES.get(kind)
    limit = module.max_bytes if module else MAX_CONTENT_BYTES
    if content_bytes(content) > limit:
        raise ValueError(f"{kind}: content over {limit // 1024} KB")
    if module is None:
        return content
    try:
        model = module.content.model_validate(content)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        reason = first["msg"].removeprefix("Value error, ")
        raise ValueError(f"{kind}: {where + ': ' if where else ''}{reason}") from None
    out = model.model_dump(mode="json", exclude_none=True)
    # Defaults such as a row's `collapsed` add bytes; the stored plan must fit too.
    if content_bytes(out) > limit:
        raise ValueError(f"{kind}: content over {limit // 1024} KB")
    return out


def content_bytes(content: Any) -> int:
    """Size as compact UTF-8 JSON, counted the same way as the web app counts it."""
    return len(json.dumps(content, separators=(",", ":"), ensure_ascii=False).encode())


def module_keys(kind: str, content: dict[str, Any]) -> set[tuple[str | None, str]]:
    module = MODULES.get(kind)
    if module is None:
        return set()
    return module.keys(module.content.model_validate(content))
