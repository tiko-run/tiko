"""Incoming webhooks (spec 060): deliveries, and the admin's routes in Settings."""

import json
from typing import Annotated

import anyio.to_thread
from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ValidationError

from app.api.deps import WorkspaceAdmin
from app.domain.errors import Conflict, FileTooLarge, ValidationFailed
from app.domain.people_sync import Counts, DeliveryRefused, PeopleDelivery
from app.domain.webhooks import Delivery, HookChange, HookIn, StoredHook, Webhook, Webhooks
from app.domain.workspaces import current_workspace

MAX_BYTES = 1024 * 1024

router = APIRouter(tags=["webhooks"])


def webhooks(request: Request) -> Webhooks:
    return request.app.state.webhooks


WebhooksDep = Annotated[Webhooks, Depends(webhooks)]


class Made(BaseModel):
    webhook: Webhook
    # Shown this once.
    secret: str


class Secret(BaseModel):
    secret: str


async def _body(request: Request) -> bytes:
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_BYTES:
        raise FileTooLarge("A delivery is at most 1 MB.")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_BYTES:
            raise FileTooLarge("A delivery is at most 1 MB.")
    return bytes(data)


def _where(error: ValidationError) -> str:
    """The first problem by its place in the body, never by the value sent there."""
    first = error.errors()[0]
    place = ""
    for part in first["loc"]:
        place += f"[{part}]" if isinstance(part, int) else (f".{part}" if place else str(part))
    return f"{place or 'body'}: {first['msg'].lower()}"


@router.post("/hooks/{hook_id}")
async def deliver(hook_id: str, request: Request, service: WebhooksDep) -> Counts:
    """A delivery; the gate has found its webhook by the secret and set its workspace."""
    hook: StoredHook = request.state.hook
    # Database work goes to a thread: a delivery waits on the workspace's lock.
    await anyio.to_thread.run_sync(service.spend, hook)
    try:
        raw = await _body(request)
    except FileTooLarge:
        await anyio.to_thread.run_sync(service.log, hook, 413, {"error": "body: over 1 MB"})
        raise
    try:
        # Any decoder ValueError: bad JSON, not UTF-8, a number too long to read.
        sent = json.loads(raw or b"null")
    except ValueError:
        await anyio.to_thread.run_sync(service.log, hook, 422, {"error": "body: not JSON"})
        raise ValidationFailed("body: not JSON") from None
    try:
        delivery = PeopleDelivery.model_validate(sent)
    except ValidationError as invalid:
        reason = _where(invalid)
        await anyio.to_thread.run_sync(service.log, hook, 422, {"error": reason})
        raise ValidationFailed(reason) from None
    try:
        counts = await anyio.to_thread.run_sync(
            request.app.state.planning.sync_people, delivery, hook.hook.id
        )
    except DeliveryRefused as refused:
        await anyio.to_thread.run_sync(service.log, hook, 422, {"error": str(refused)})
        raise ValidationFailed(str(refused)) from None
    except Conflict as off:
        await anyio.to_thread.run_sync(service.log, hook, 409, {"error": off.message})
        raise
    await anyio.to_thread.run_sync(service.log, hook, 200, counts.model_dump())
    return counts


def _workspace() -> str:
    workspace = current_workspace.get()
    assert workspace is not None
    return workspace


@router.get("/webhooks")
def list_webhooks(admin: WorkspaceAdmin, service: WebhooksDep) -> list[Webhook]:
    return service.list(_workspace())


@router.post("/webhooks", status_code=201)
def make_webhook(body: HookIn, admin: WorkspaceAdmin, service: WebhooksDep) -> Made:
    hook, secret = service.make(_workspace(), body, admin.id)
    return Made(webhook=hook, secret=secret)


@router.patch("/webhooks/{hook_id}")
def change_webhook(
    hook_id: str, body: HookChange, admin: WorkspaceAdmin, service: WebhooksDep
) -> Webhook:
    return service.change(_workspace(), hook_id, body)


@router.post("/webhooks/{hook_id}/secret")
def replace_secret(hook_id: str, admin: WorkspaceAdmin, service: WebhooksDep) -> Secret:
    return Secret(secret=service.replace_secret(_workspace(), hook_id))


@router.delete("/webhooks/{hook_id}", status_code=204)
def remove_webhook(
    hook_id: str, admin: WorkspaceAdmin, service: WebhooksDep, request: Request
) -> Response:
    service.remove(_workspace(), hook_id)
    # Its people are hand-kept now: open Gantts read them again.
    request.app.state.live.planning_changed(_workspace())
    return Response(status_code=204)


@router.get("/webhooks/{hook_id}/deliveries")
def list_deliveries(hook_id: str, admin: WorkspaceAdmin, service: WebhooksDep) -> list[Delivery]:
    return service.deliveries(_workspace(), hook_id)
