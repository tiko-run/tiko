from fastapi import APIRouter

from app.api import (
    accounts,
    auth,
    boards,
    demo,
    files,
    folders,
    hooks,
    invites,
    jql,
    live,
    me,
    people,
    planning,
    privacy,
    public,
    settings,
    sign_in,
    stickers,
    tasks,
    transfer,
    version,
    votes,
    workspaces,
)

router = APIRouter(prefix="/api")
router.include_router(auth.router)
router.include_router(sign_in.router)
router.include_router(me.router)
router.include_router(people.router)
router.include_router(workspaces.router)
router.include_router(accounts.router)
router.include_router(planning.router)
router.include_router(hooks.router)
router.include_router(invites.router)
router.include_router(transfer.router)
router.include_router(boards.router)
router.include_router(votes.router)
router.include_router(files.boards)
router.include_router(stickers.router)
router.include_router(folders.router)
router.include_router(public.router)
router.include_router(files.public)
router.include_router(stickers.public)
router.include_router(live.router)
router.include_router(tasks.router)
router.include_router(jql.router)
router.include_router(settings.router)
router.include_router(privacy.router)
router.include_router(demo.router)
router.include_router(version.router)
