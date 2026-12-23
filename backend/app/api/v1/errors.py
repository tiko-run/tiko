"""The error body every v1 route answers with, and how a route declares its 409."""

from typing import Any

from pydantic import BaseModel


class ErrorDetail(BaseModel):
    code: str
    message: str


class Error(BaseModel):
    """Every error of v1; clients must ignore codes they do not know."""

    error: ErrorDetail


def refuses(*reasons: str) -> dict[int | str, dict[str, Any]]:
    """The 409 of a route, each reason starting with its code."""
    return {409: {"model": Error, "description": "Refused: " + "; ".join(reasons)}}


AMBIGUOUS = "`ambiguous_key`, a bare key two trackers know"
CONFLICT = "`conflict`, an id is taken on the board"
LOCKED = "`element_locked`, an element is locked in place"
NOT_YOURS = "`not_api_element`, it was not added through the API"
RELOAD = "`version_conflict`, the board was saved by another call at the same time; try again"
SAVING = "`conflict`, the board kept changing while tiko saved a copy"
TIMERS = "`timer_limit`, the board holds too many waiting reminders"
VOTING = "`vote_running`, a vote is running"
