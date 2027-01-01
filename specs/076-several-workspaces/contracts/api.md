# API: several workspaces

Each slice fixes its part before its code. Shapes not named here do not change.

## The workspace of a request (`workspace-scope`)

Every route is of one of three kinds. A test fails when a route is of none.

**Named by a board.** `/api/boards/{board_id}` and all under it, with the live socket. They take no prefix: the workspace is the board's, when the person is a member there, and `404` otherwise.

**Without a workspace.** They take no prefix, and a person in no workspace can use them:

- `/api/auth/*`, `PATCH /api/me`, `PUT /api/me/password`
- `GET /api/invites/{token}`, `POST /api/invites/{token}/accept` and `/join`
- `/api/accounts/*`, `/api/privacy/*`, `/api/version*`, `/api/update`
- `GET /api/boards/by-public/{token}`, which answers `404` to anyone who is not a member of the board's workspace
- `/api/public/*`, `/api/v1/*`, `/api/mcp`, `/api/hooks/*`: a public link, a key and a webhook name their workspace themselves

**In a workspace.** All the others, `GET` and `POST /api/boards`, `POST /api/boards/import`, `POST /api/invites` and `DELETE /api/invites/{id}` among them. Their address is `/api/w/{workspace_id}/…`. The server checks on every request that the person is a member and takes their role there.

| Request for a route in a workspace | Answer |
|---|---|
| With the prefix, signed out | `401`, as today |
| With the prefix, the person is not in it or it does not exist | `404 workspace_not_found` |
| Without it, the person is in one | works in that one |
| Without it, in several | `409 workspace_needed` |
| Without it, in none | `403 no_workspace`, as today |

The prefix on a route of the first two kinds answers `404 not_found`.

The socket of a board the person cannot reach, or of a wrong public link, is accepted and closed with `4403`, as when access ends. With the prefix it is refused.

```json
{"error": {"code": "workspace_needed", "message": "Say which workspace this is for."}}
{"error": {"code": "workspace_not_found", "message": "There is no such workspace, or you are not in it."}}
```

## `me` (`workspace-scope`)

Everywhere `me` is answered (`GET /api/auth/status`, `POST /api/auth/signup`, `PATCH /api/me`) it gains `workspaces`, sorted by name:

```json
{
  "id": "u1", "username": "mira", "name": "Mira Example", "server_admin": false,
  "role": null,
  "workspace": null,
  "workspaces": [
    {"id": "w1", "name": "Acme", "role": "admin"},
    {"id": "w2", "name": "Birch", "role": "member"}
  ]
}
```

`workspace` and `role` stay for tabs from before the upgrade: they are filled for a person in exactly one workspace and `null` otherwise. `in_workspace` in `GET /api/accounts` means "in at least one".

## Boards (`workspace-switch`)

- `GET /api/boards/{board_id}/workspace`: `{"id": "w2"}` for anyone who can open the board, `404` otherwise.
- `GET /api/boards/by-public/{token}` gains `workspace_id`.

## Invites (`workspace-switch`)

- `GET /api/invites/{token}` gains `workspace`: `{"id": "w2", "name": "Birch"}` for an invite, `null` for a password reset. `name` is `null` until an admin has named the workspace, and while it is called "Default". Whoever holds the link sees the name.
- `POST /api/invites/{token}/join` works for a person who is in other workspaces and answers `200` with the entry of `workspaces` they got, instead of `204`.
- `410 invite_expired` of `GET /api/invites/{token}` carries `workspace`, the id of the one the invite led to, for a person who is in it. The web app opens it; everyone else is told that the link expired.
- `409 in_workspace` now means "You are already in this workspace." The link stays usable. A demo visitor gets `409 sign_up_first`, "Sign up to join a workspace.", for any invite.

## `PATCH /api/w/{workspace_id}/workspace` (`workspace-switch`)

`{"name": "Birch"}`, 1 to 64 characters after trimming, for an admin; answers the entry of `workspaces`. This route and the new ones below have no form without the prefix.

## The owner (`workspace-owner`)

- An entry of `workspaces` and a person in `GET /api/people` gain `owner`. It is `false` in a demo workspace.
- `PUT /api/w/{workspace_id}/workspace/owner` with `{"user_id": "u2"}`, for the owner: `204`. `404` for someone outside the workspace, `422` for a disabled account, `403` for anyone else and in a demo workspace.
- `GET /api/w/{workspace_id}/me/workspace`: what to tell the person before they leave. `{"boards": 3, "owner_id": "u2", "owner_name": "Dan Example", "alone": false}`: the boards they own there, those in the trash too, who gets them, and whether nobody else active is in the workspace. `owner_id` is `null` in a demo workspace.
- `DELETE /api/w/{workspace_id}/me/workspace`: the person leaves; `204`. `403` in a demo workspace.
- `409 owner_must_stay`, "Hand the workspace over first.", when the owner leaves, or when anyone removes the owner or makes them a member. An admin who removes themselves through `DELETE /api/people/{id}` still gets `422`.
- `GET /api/accounts`: each account gains `passes_on`, the workspaces that disabling it would hand over: `[{"workspace": "Birch", "to": "Dan Example"}]`.
- `PATCH /api/accounts/{id}` with `{"disabled": true}` hands them over in the same transaction. `409 last_admin` when one of them has no other active admin; then nothing changes in any of them. Enabling the account again does not give them back.

## What ends with a membership

| | Leaves | Removed | Disabled |
|---|---|---|---|
| Boards they own there | to the workspace owner | to the admin who removed them, as today | stay theirs, as today |
| API keys of this workspace | end | end | end in every workspace, as today |
| Tracker tokens, task caches, My day | deleted | deleted | kept |
| Their stars and folders there | go with the access, as today | the same | kept |
| Sockets | those of this workspace close with `4403` | the same | all close, as today |
| Session and other workspaces | stay | stay | sessions end, as today |

Webhooks belong to the workspace and stay. Someone who comes back starts anew.
