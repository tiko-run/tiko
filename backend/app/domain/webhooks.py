"""Incoming webhooks (spec 060): each belongs to one workspace and does one kind of thing."""

import secrets
import string
import time
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.domain.errors import Forbidden, NotFound, RateLimited, ValidationFailed
from app.domain.ports import Attempts, WebhookRepo
from app.domain.sessions import token_hash

PREFIX = "tikohook_"
_ALPHABET = string.ascii_letters + string.digits
_LENGTH = 40
MAX_HOOKS = 20
KEPT_DELIVERIES = 50
# Authenticated deliveries a webhook takes an hour.
PER_HOUR = 60
# Requests with a webhook secret tiko does not know, per client address and minute.
WRONG_SECRETS = 30

Kind = Literal["people"]
# Named here: inside `Webhooks` its own `list` method would shadow the type.
Deliveries = list["Delivery"]


class Webhook(BaseModel):
    id: str
    name: str
    kind: Kind
    paused: bool = False
    created_at: str


class StoredHook(BaseModel):
    hook: Webhook
    workspace_id: str


class Delivery(BaseModel):
    at: str
    code: int
    # What changed, or the error naming a place in the body, never a person.
    summary: dict[str, Any]


class HookIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    kind: Kind = "people"

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("enter a name")
        return value


class HookChange(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    paused: bool | None = None


def _iso(at: datetime) -> str:
    return at.isoformat(timespec="seconds")


def _secret() -> str:
    return PREFIX + "".join(secrets.choice(_ALPHABET) for _ in range(_LENGTH))


class Webhooks:
    def __init__(
        self,
        repo: WebhookRepo,
        attempts: Attempts,
        offered: bool = True,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._repo = repo
        self._attempts = attempts
        # False where anyone can sign up: a demo instance offers no webhooks.
        self.offered = offered
        self._clock = clock

    def list(self, workspace: str) -> list[Webhook]:
        return self._repo.list(workspace)

    def make(self, workspace: str, body: HookIn, by: str) -> tuple[Webhook, str]:
        """The webhook and its secret, shown this once."""
        if not self.offered:
            raise Forbidden("Webhooks are switched off here.")
        hook = Webhook(
            id=uuid.uuid4().hex, name=body.name, kind=body.kind, created_at=_iso(self._clock())
        )
        secret = _secret()
        if not self._repo.add(hook, token_hash(secret), workspace, by, MAX_HOOKS):
            raise ValidationFailed(f"A workspace has at most {MAX_HOOKS} webhooks.")
        return hook, secret

    def change(self, workspace: str, hook_id: str, body: HookChange) -> Webhook:
        hook = self._own(workspace, hook_id)
        changed = hook.model_copy(update=body.model_dump(exclude_none=True))
        changed.name = changed.name.strip() or hook.name
        self._repo.update(changed)
        return changed

    def replace_secret(self, workspace: str, hook_id: str) -> str:
        """A new secret; the old one stops on the next request, nothing caches it."""
        self._own(workspace, hook_id)
        secret = _secret()
        self._repo.set_secret(hook_id, token_hash(secret))
        return secret

    def remove(self, workspace: str, hook_id: str) -> None:
        self._own(workspace, hook_id)
        self._repo.remove(hook_id)

    def deliveries(self, workspace: str, hook_id: str) -> Deliveries:
        self._own(workspace, hook_id)
        return self._repo.deliveries(hook_id, workspace)

    def resolve(self, hook_id: str, token: str) -> StoredHook | None:
        """The webhook a delivery names, found by its secret first; None for anything else."""
        if not self.offered or not token.startswith(PREFIX):
            return None
        found = self._repo.by_hash(token_hash(token))
        if found is None or not secrets.compare_digest(found.hook.id, hook_id):
            return None
        return None if found.hook.paused else found

    def spend(self, hook: StoredHook) -> None:
        """One of the webhook's deliveries this hour."""
        now = time.time()
        opened = self._attempts.spend("webhook", hook.hook.id, PER_HOUR, 3600.0, now)
        if opened is not None:
            wait = max(1, int(opened + 3600 - now))
            raise RateLimited(f"A webhook takes {PER_HOUR} deliveries an hour.", wait)

    def log(self, hook: StoredHook, code: int, summary: dict[str, Any]) -> None:
        delivery = Delivery(at=_iso(self._clock()), code=code, summary=summary)
        self._repo.add_delivery(hook.hook.id, hook.workspace_id, delivery, KEPT_DELIVERIES)

    def _own(self, workspace: str, hook_id: str) -> Webhook:
        found = next((h for h in self._repo.list(workspace) if h.id == hook_id), None)
        if found is None:
            raise NotFound("No such webhook.")
        return found
