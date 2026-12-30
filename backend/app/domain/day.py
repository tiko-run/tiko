"""What a person changed in the widgets of My day (spec 071)."""

import json
import re
from typing import Any

from pydantic import BaseModel, ConfigDict

from app.domain.errors import ValidationFailed

MAX_WIDGETS = 50
MAX_BYTES = 16 * 1024
_ID = re.compile(r"[a-z][a-z0-9-]{0,39}")

type Widgets = dict[str, dict[str, Any]]


class Day(BaseModel):
    """By widget id; the server does not read what is inside."""

    widgets: Widgets = {}


class DayChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # None takes a widget's settings away.
    widgets: dict[str, dict[str, Any] | None]


def merge(kept: Widgets, change: DayChange) -> Widgets:
    """The settings after a change: the widgets it does not name stay as they are."""
    if bad := [name for name in change.widgets if not _ID.fullmatch(name)]:
        raise ValidationFailed(f"widgets: {bad[0][:60]!r} is not a widget id")
    after = {name: value for name, value in {**kept, **change.widgets}.items() if value is not None}
    if len(after) > MAX_WIDGETS:
        raise ValidationFailed(f"widgets: up to {MAX_WIDGETS} are kept")
    try:
        size = len(json.dumps(after, ensure_ascii=False, allow_nan=False).encode())
    except (ValueError, RecursionError) as exc:
        # NaN, half of a surrogate pair: JSON a database cannot hold.
        raise ValidationFailed("widgets: these settings cannot be stored") from exc
    if size > MAX_BYTES:
        raise ValidationFailed(f"widgets: settings take up to {MAX_BYTES // 1024} KB in all")
    if _has_nul(after):
        raise ValidationFailed("widgets: these settings cannot be stored")
    return after


def _has_nul(value: object) -> bool:
    if isinstance(value, str):
        return "\0" in value
    if isinstance(value, dict):
        return any(_has_nul(k) or _has_nul(v) for k, v in value.items())
    return isinstance(value, list) and any(_has_nul(item) for item in value)
