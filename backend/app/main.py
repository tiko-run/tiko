import asyncio
import logging
import platform
import random
import ssl
import time
from collections.abc import Callable, Sequence
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from functools import partial
from pathlib import Path
from typing import NoReturn
from urllib.parse import urlsplit

import anyio.to_thread
import httpx
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from sentry_sdk.transport import Transport

from app import extending
from app.adapters import password_file
from app.adapters.errors import sentry as error_reports
from app.adapters.live.rooms import LiveRooms
from app.adapters.live.workers import Workers
from app.adapters.mail.smtp import LogMailer, SmtpMailer
from app.adapters.network import PublicTransport, Resolver, resolve_host
from app.adapters.pictures import PillowPictures
from app.adapters.releases.github import GitHubReleaseFeed
from app.adapters.secrets.fernet import FernetSecretBox, NullSecretBox
from app.adapters.services.apple import Apple
from app.adapters.services.github import GitHub
from app.adapters.services.google import Google
from app.adapters.stats.http import HttpStatsSender
from app.adapters.stickers.lottie import LottieStickers
from app.adapters.storage import copy_sqlite, demo_split, gantt_split, reminder_index
from app.adapters.storage import postgres as storage
from app.adapters.storage.update_backups import DumpUpdateBackups
from app.adapters.tasks.caldav import CalDavReaders
from app.adapters.tasks.demo import DemoTaskProvider
from app.adapters.tasks.github import GitHubReaders
from app.adapters.tasks.jira_cloud import JiraCloudProvider
from app.adapters.tasks.jira_dc import JiraDateFields, JiraDcProvider, JiraPrefixes
from app.adapters.tasks.jira_kind import check_site, find_kind
from app.adapters.tasks.linear import LinearReaders
from app.adapters.tasks.own import OwnTaskProvider
from app.adapters.tasks.todoist import TodoistReaders
from app.adapters.updater.http import HttpUpdater, ensure_token
from app.api import mcp, v1
from app.api.errors import register_error_handlers
from app.api.gate import PasswordGate
from app.api.routes import router
from app.api.sign_in import ways
from app.api.workspace import WorkspaceAddress, WorkspaceScope
from app.config import DEFAULT_DB_PATH, Settings, get_settings
from app.domain import demo, usage
from app.domain.accounts import Accounts, Limiter
from app.domain.api_keys import ApiKeys
from app.domain.boards import purge_trash
from app.domain.copies import KEEP_DAYS
from app.domain.errors import NotFound
from app.domain.files import DEMO_QUOTA_MB, Files, clean_files
from app.domain.invites import Invites
from app.domain.members import Members
from app.domain.my_tasks import MyTasksService
from app.domain.newcomers import Newcomers
from app.domain.own_tasks import OwnTasks
from app.domain.ownership import Ownership
from app.domain.places import THREADS, places
from app.domain.planning import Planning
from app.domain.ports import (
    BoardCopies,
    BoardRepo,
    FlowRepo,
    FolderRepo,
    Mailer,
    ReleaseFeed,
    StatsSender,
    UnusedFiles,
    Updater,
)
from app.domain.public import PICTURE_WINDOW_S, PublicLinks
from app.domain.refresh import RefreshService
from app.domain.reminders import Reminders
from app.domain.room import Rooms
from app.domain.services import Service
from app.domain.sessions import Sessions, iso
from app.domain.settings import (
    JiraCredentials,
    LockedField,
    SettingsService,
    normalize_base_url,
)
from app.domain.sign_in import SignIn, check_email
from app.domain.stickers import Stickers
from app.domain.tasks import GITHUB, LINEAR, TODOIST
from app.domain.updates import OneClickUpdate, UpdateService
from app.domain.upgrade import adopt_orphans, bootstrap_admin
from app.domain.usage import Deploy, HostOs, Privacy
from app.domain.voting import Voting
from app.domain.webhooks import Webhooks
from app.domain.workspaces import Memberships, current_workspace, in_workspace
from app.observability import (
    DEMO_LIMIT,
    DEMO_VISITORS,
    LIVE_OUTBOX,
    LIVE_ROOMS,
    LIVE_SOCKETS,
    PLACES_BUSY,
    THREADS_BUSY,
    RequestContextMiddleware,
    metrics_response,
    register_secret,
    serve_metrics,
    setup_logging,
    watch_loop,
)
from app.version import VERSION

log = logging.getLogger(__name__)

# The Fernet key is a plain SHA-256 of this string, so a short one is easy to brute-force.
MIN_SECRET_KEY_LENGTH = 32
# Rows nobody can reach any more go within the hour.
HOUSEKEEPING_EVERY_S = 3600


def _jira_client(
    settings: Settings, transport: httpx.BaseTransport | None, resolver: Resolver
) -> httpx.Client:
    verify: ssl.SSLContext | bool = settings.jira_tls_verify
    if settings.jira_ca_bundle:
        verify = ssl.create_default_context(cafile=settings.jira_ca_bundle)
    if transport is None and not settings.jira_private:
        transport = PublicTransport(verify, resolver)
    return httpx.Client(
        verify=verify, timeout=httpx.Timeout(15.0, connect=5.0), transport=transport
    )


NO_RULES = "TIKO_SIGN_UP=open needs an extension that lets people create workspaces"


def _refuse(why: str) -> NoReturn:
    """Ends the process with one line in the log."""
    log.error("%s; tiko does not start", why)
    raise SystemExit(1)


def _services(settings: Settings, transport: httpx.BaseTransport | None) -> dict[str, Service]:
    """The services people sign in with here, by name."""
    made: dict[str, Callable[..., Service]] = {"google": Google, "apple": Apple, "github": GitHub}
    # No redirects: a secret goes only to the address in the code.
    client = httpx.Client(timeout=httpx.Timeout(10.0, connect=5.0), transport=transport)
    found = {}
    for name, values in settings.services.items():
        register_secret(values[-1])
        back = f"{settings.tiko_url}/api/auth/services/{name}/return"
        found[name] = made[name](client, *values, back)
    return found


def _password(settings: Settings) -> str:
    """The first admin's password: TIKO_PASSWORD, or one generated into the password file."""
    if settings.tiko_password and settings.tiko_password.get_secret_value():
        password = settings.tiko_password.get_secret_value()
    else:
        password, created = password_file.load_or_create(settings.password_file)
        if created:
            # Printed once on purpose: without ENV this is the only way the owner learns it.
            log.warning("tiko password: %s (saved to %s)", password, settings.password_file)
        else:
            log.info("tiko password is in %s", settings.password_file)
    register_secret(password)
    return password


def _tracker_env(settings: Settings) -> dict[LockedField, str]:
    env: dict[LockedField, str] = {}
    if settings.tiko_tracker:
        env["provider"] = settings.tiko_tracker
    if settings.jira_base_url:
        # A typo here should stop the start, not surface later as failing cards.
        env["jira_base_url"] = normalize_base_url(settings.jira_base_url)
        if not settings.jira_private and not env["jira_base_url"].startswith("https://"):
            log.warning("JIRA_BASE_URL needs https:// while private networks are denied")
    return env


def _deploy(settings: Settings, hosting: str | None) -> Deploy:
    if settings.tiko_demo:
        return "demo"
    if settings.tiko_deploy:
        return settings.tiko_deploy
    return hosting if hosting in ("railway", "render") else "compose"


def _arch() -> str:
    machine = platform.machine().lower()
    return {"x86_64": "amd64", "amd64": "amd64", "aarch64": "arm64", "arm64": "arm64"}.get(
        machine, "other"
    )


def _host_os(settings: Settings) -> HostOs | None:
    if settings.tiko_host_os:
        return settings.tiko_host_os
    # In a container set up by hand the host is unknown: Linux is only the container's.
    if Path("/.dockerenv").exists():
        return None
    system = platform.system()
    return {"Linux": "linux", "Darwin": "darwin", "Windows": "windows"}.get(system, "other")


async def ping_daily(privacy: Privacy, sleep=asyncio.sleep, clock=time.time) -> None:
    await sleep(usage.FIRST_PING_S)
    while True:
        try:
            left = await anyio.to_thread.run_sync(privacy.ping_due_in, clock())
            if left <= 0:
                await anyio.to_thread.run_sync(privacy.send_ping, clock())
                left = usage.PING_EVERY_S
        except Exception:
            # Usage stats never make noise in the log of the instance they describe.
            log.debug("usage ping failed", exc_info=True)
            left = usage.PING_EVERY_S
        await sleep(left + random.uniform(0, usage.PING_JITTER_S))


def create_app(
    settings: Settings | None = None,
    jira_transport: httpx.BaseTransport | None = None,
    github_transport: httpx.BaseTransport | None = None,
    caldav_transport: httpx.BaseTransport | None = None,
    linear_transport: httpx.BaseTransport | None = None,
    todoist_transport: httpx.BaseTransport | None = None,
    resolver: Resolver = resolve_host,
    release_feed: ReleaseFeed | None = None,
    updater: Updater | None = None,
    stats_sender: StatsSender | None = None,
    error_transport: type[Transport] | None = None,
    clock: Callable[[], float] = time.time,
    extensions: Sequence[extending.Found] | None = None,
    mailer: Mailer | None = None,
    service_transport: httpx.BaseTransport | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    setup_logging(settings.log_level)

    key = settings.tiko_secret_key.get_secret_value() if settings.tiko_secret_key else ""
    if key and len(key) < MIN_SECRET_KEY_LENGTH:
        log.warning("TIKO_SECRET_KEY is short; use openssl rand -base64 32")

    async def clean_demo(visitors: demo.DemoVisitors) -> None:
        while True:
            try:
                gone = await anyio.to_thread.run_sync(visitors.cleanup, time.time())
                if gone:
                    log.info("demo cleanup: %d visitors deleted", gone)
            except Exception:
                log.exception("demo cleanup failed")
            await asyncio.sleep(demo.CLEANUP_EVERY_S)

    async def housekeeping(
        boards: BoardRepo,
        folders: FolderRepo,
        files: UnusedFiles,
        keys: ApiKeys,
        copies: BoardCopies,
        ownership: Ownership,
        flows: FlowRepo,
    ) -> None:
        while True:
            try:
                purged = await anyio.to_thread.run_sync(purge_trash, boards, datetime.now(UTC))
                if purged:
                    log.info("housekeeping: %d boards deleted for good from the trash", purged)
                gone = await anyio.to_thread.run_sync(folders.forget_unreachable)
                if gone:
                    log.info("housekeeping: %d stars, folders and places deleted", gone)
                cleaned = await anyio.to_thread.run_sync(clean_files, files, datetime.now(UTC))
                if cleaned:
                    log.info("housekeeping: %d unused pictures deleted", cleaned)
                ended = await anyio.to_thread.run_sync(keys.purge)
                if ended:
                    log.info("housekeeping: %d ended API keys deleted", ended)
                await anyio.to_thread.run_sync(flows.purge, iso(time.time()))
                old = (datetime.now(UTC) - timedelta(days=KEEP_DAYS)).isoformat()
                expired = await anyio.to_thread.run_sync(copies.purge, old)
                if expired:
                    log.info("housekeeping: %d saved board copies deleted", expired)
                erased = await anyio.to_thread.run_sync(ownership.erase)
                if erased:
                    log.info("housekeeping: %d closed workspaces erased", erased)
            except Exception:
                log.exception("housekeeping failed")
            await asyncio.sleep(HOUSEKEEPING_EVERY_S)

    async def forget_guests(links: PublicLinks) -> None:
        # Not left to the next guest's request: a quiet instance would keep the hashes for good.
        while True:
            try:
                await anyio.to_thread.run_sync(links.forget_guests)
            except Exception:
                log.exception("forgetting guests' picture budgets failed")
            await asyncio.sleep(PICTURE_WINDOW_S)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # A thread that waits for a tracker costs little; the rest must outnumber them.
        anyio.to_thread.current_default_thread_limiter().total_tokens = THREADS
        # One process cleans up for all of them.
        cleaner = (
            asyncio.create_task(clean_demo(app.state.visitors))
            if app.state.visitors and settings.tiko_worker == 0
            else None
        )
        keeper = (
            asyncio.create_task(
                housekeeping(
                    app.state.boards,
                    app.state.folders,
                    app.state.unused_files,
                    app.state.api_keys,
                    app.state.copies,
                    app.state.ownership,
                    flows,
                )
            )
            if settings.tiko_worker == 0
            else None
        )
        forgetter = (
            asyncio.create_task(forget_guests(app.state.public_links))
            if settings.tiko_worker == 0
            else None
        )
        watcher = asyncio.create_task(watch_loop(live_gauges))
        # One ping per instance, not per process.
        pinger = (
            asyncio.create_task(ping_daily(app.state.privacy))
            if settings.tiko_worker == 0
            else None
        )
        repeating = (
            [asyncio.create_task(extending.repeat(*job)) for job in extension_jobs]
            if settings.tiko_worker == 0
            else []
        )
        if workers:
            await workers.listen()
        # Each process counts its own, so each has a port: Prometheus reads them all.
        port = settings.tiko_metrics_port and settings.tiko_metrics_port + settings.tiko_worker
        if port and not metrics_token:
            log.warning(
                "TIKO_METRICS_PORT is set without TIKO_METRICS_TOKEN: the port stays closed"
            )
        listener = (
            serve_metrics(port, metrics_token, demo_gauges) if port and metrics_token else None
        )
        # A mounted app's own lifespan never runs: the MCP server's session manager starts here.
        async with app.state.mcp.session_manager.run():
            yield
        if listener:
            await anyio.to_thread.run_sync(listener.shutdown)
            listener.server_close()
        watcher.cancel()
        if pinger:
            pinger.cancel()
        if cleaner:
            cleaner.cancel()
        if keeper:
            keeper.cancel()
        if forgetter:
            forgetter.cancel()
        for task in repeating:
            task.cancel()
        if workers:
            await workers.close()
        if mailer:
            await anyio.to_thread.run_sync(mailer.close)
        # Open boards are saved and their sockets told to come back.
        await rooms.shutdown()

    app = FastAPI(title=settings.app_name, lifespan=lifespan)
    # Before the database changes: a server that will not start must leave it as it was.
    found = extending.checked(extending.find() if extensions is None else extensions)
    if settings.tiko_sign_up == "open" and not found:
        _refuse(NO_RULES)
    db = storage.shared(settings.database_url)
    # Before anything reads or makes accounts: the first admin would be made anew.
    copy_sqlite.copy_once(db, settings.db_path)
    if settings.tiko_demo:
        demo_split.move_once(db)
    # Before any room opens: a tab must never meet a Gantt kept as one value.
    gantt_split.split_once(db)
    reminder_index.index_once(db)
    users = storage.UserRepo(db)
    member_repo = storage.MemberRepo(db)
    quota_mb = settings.tiko_files_quota_mb or (DEMO_QUOTA_MB if settings.tiko_demo else None)
    rooms_left = app.state.rooms = Rooms(quota_mb * 1024 * 1024 if quota_mb else None)
    app.state.room_use = storage.RoomUse(db)
    app.state.boards = storage.BoardRepo(db, rooms=rooms_left)
    app.state.folders = storage.FolderRepo(db)
    app.state.api_elements = storage.ApiElementRepo(db)
    app.state.unused_files = storage.UnusedFiles(db)
    rooms = LiveRooms(app.state.boards, member_repo, storage.Workspaces(db))
    rooms.copies = app.state.copies = storage.BoardCopies(db)
    workers = (
        Workers(rooms, settings.tiko_worker, settings.tiko_workers, settings.tiko_workers_dir)
        if settings.tiko_workers > 1 and settings.tiko_workers_dir
        else None
    )
    app.state.live = workers or rooms
    app.state.reminders = Reminders(storage.ReminderRepo(db), member_repo, app.state.live)
    attempts = app.state.attempts = storage.Attempts(db)
    app.state.api_keys = ApiKeys(
        storage.ApiKeyRepo(db),
        users,
        attempts,
        enabled=lambda: app.state.settings.api_keys(),
        offered=not settings.tiko_demo,
        full_allowed=lambda: app.state.settings.full_keys(),
    )
    app.state.webhooks = Webhooks(storage.WebhookRepo(db), attempts, offered=not settings.tiko_demo)
    app.state.sessions = Sessions(
        storage.SessionRepo(db),
        app.state.live,
        touch_demo=partial(demo.touch, users) if settings.tiko_demo else None,
        on_signed_out=app.state.api_keys.end_for_person,
    )
    if workers:
        # The other processes keep sessions for 30 s too.
        workers.heard("end_session", app.state.sessions.uncache)
        workers.heard("end_person", app.state.sessions.uncache_person)
        workers.heard("recheck_person", app.state.sessions.uncache_person)
    browsers = storage.KnownBrowsers(db)
    app.state.accounts = Accounts(
        users,
        app.state.sessions,
        attempts,
        browsers,
        forget_first_password=partial(password_file.remove, settings.password_file),
    )
    if mailer is None and settings.smtp:
        if settings.smtp == "log":
            mailer = LogMailer()
        else:
            register_secret(settings.smtp.password.get_secret_value())
            mailer = SmtpMailer(settings.smtp, settings.tiko_mail_from)
    flows = storage.FlowRepo(db)
    app.state.ownership = Ownership(users, app.state.live)
    app.state.tracker_tests = Limiter(
        "tracker-test", 10, 60.0, "Too many tests. Try again in a minute.", attempts
    )
    app.state.passwords = settings.tiko_passwords == "on"
    app.state.legal = {
        "terms_url": settings.tiko_terms_url,
        "privacy_url": settings.tiko_privacy_url,
    }
    newcomers = Newcomers(
        users,
        storage.InviteRepo(db),
        app.state.ownership,
        attempts,
        settings.tiko_sign_up == "open",
    )
    app.state.site_url = settings.tiko_url
    app.state.services = _services(settings, service_transport)
    app.state.ways = ways
    app.state.sign_in = SignIn(
        users,
        app.state.accounts,
        app.state.sessions,
        flows,
        storage.IdentityRepo(db),
        browsers,
        attempts,
        mailer,
        urlsplit(settings.tiko_url).netloc,
        settings.tiko_mail_limit,
        newcomers,
    )
    app.state.board_limit = settings.tiko_board_limit
    app.state.files = Files(
        storage.FileStore(db, rooms=rooms_left),
        PillowPictures(),
    )
    art = LottieStickers(Path(settings.sticker_cache))
    app.state.stickers = Stickers(art, storage.StickerPack(db), app.state.files)
    app.state.invites = Invites(storage.InviteRepo(db), app.state.accounts, app.state.sessions)
    # The first admin and everything left from before accounts belong to the default workspace.
    with in_workspace(db.default_workspace):
        by_mail = (
            check_email(settings.tiko_admin_email)
            if settings.tiko_passwords == "off" and settings.tiko_admin_email
            else None
        )
        if settings.tiko_passwords == "off" and not by_mail and not users.count():
            _refuse("TIKO_PASSWORDS=off needs TIKO_ADMIN_EMAIL for the first admin")
        created = bootstrap_admin(app.state.accounts, users, lambda: _password(settings), by_mail)
    if settings.tiko_passwords == "off" and not users.reachable_admin():
        _refuse(
            "TIKO_PASSWORDS=off: no server admin has an e-mail address, so none could sign in."
            " Start with passwords, add one in Settings, Profile, and turn them off then"
        )
    env_password = settings.tiko_password and settings.tiko_password.get_secret_value()
    if not created and env_password:
        log.info("TIKO_PASSWORD is not used once people exist; each signs in with their own")
    credentials = storage.CredentialRepo(db)
    with in_workspace(db.default_workspace):
        adopt_orphans(users, member_repo, credentials)
    users.settle_owners()
    app.state.members = Members(member_repo, users, app.state.live)
    app.state.voting = Voting(
        storage.VoteRepo(db),
        app.state.boards,
        lambda: {p.id: p.name for p in users.list()},
        app.state.live,
    )
    rooms.locks = app.state.voting.running_elements
    app.state.memberships = Memberships(
        users,
        app.state.sessions,
        app.state.live,
        on_removed=app.state.api_keys.end_for_member,
        owns_up_to=app.state.ownership.limit,
    )
    # Added before the request context, so it runs inside it and 401s are logged and counted.
    metrics_token = (
        settings.tiko_metrics_token.get_secret_value().strip()
        if settings.tiko_metrics_token
        else ""
    )
    if metrics_token:
        register_secret(metrics_token)
    # Inside the gate, so the person is known.
    app.state.workspaces = storage.Workspaces(db)
    app.add_middleware(
        WorkspaceScope, lookup=app.state.workspaces, keys_enabled=app.state.api_keys.enabled
    )
    app.add_middleware(
        PasswordGate,
        sessions=app.state.sessions,
        metrics_token=metrics_token,
        api_keys=app.state.api_keys,
        attempts=attempts,
        webhooks=app.state.webhooks,
    )
    # Outside the gate, which knows the paths without a workspace in them.
    app.add_middleware(WorkspaceAddress)
    app.add_middleware(RequestContextMiddleware)
    register_error_handlers(app)

    def is_here(user_id: str) -> bool:
        found = users.get(user_id)
        return found is not None and not found.disabled

    app.state.snapshots = storage.SnapshotRepo(db)
    own = OwnTasks(storage.OwnTaskRepo(db), is_here)
    # Built per request, for its person.
    app.state.own_tasks = partial(OwnTaskProvider, own)
    app.state.prefix_choices = storage.PrefixChoiceRepo(db)
    app.state.day = storage.DayRepo(db)
    box = FernetSecretBox(key) if key else NullSecretBox()
    app.state.refresher = RefreshService()
    app.state.my_tasks = MyTasksService(app.state.refresher.pause, clock)

    def tracker_changed() -> None:
        workspace = current_workspace.get()
        app.state.refresher.reset(workspace)
        if workers:
            workers.tell("tracker_changed", workspace)

    if workers:
        workers.heard("tracker_changed", app.state.refresher.reset)
    client = _jira_client(settings, jira_transport, resolver)

    def check_address(url: str) -> None:
        # Looking a name up may hang like the tracker itself.
        with places.take("setup"):
            check_site(url, None if settings.jira_private else resolver)

    service = SettingsService(
        storage.SettingsRepo(db),
        credentials,
        box,
        secret_key_configured=bool(key),
        on_token=register_secret,
        on_change=tracker_changed,
        on_public_off=lambda: app.state.live.end_public(workspace=current_workspace.get()),
        on_token_change=lambda user_id, source: app.state.snapshots.scoped(user_id).forget(source),
        env=_tracker_env(settings),
        find_kind=lambda url: find_kind(client, url),
        check_address=check_address,
    )
    app.state.settings = service
    app.state.planning = Planning(
        storage.SettingsRepo(db),
        storage.PlanningTypeRepo(db),
        storage.PlanningPeopleRepo(db),
        storage.PlanningFieldRepo(db),
        storage.PlanningViewRepo(db),
        storage.PlanningStageRepo(db),
        on_change=lambda: app.state.live.planning_changed(current_workspace.get()),
    )
    # A new install starts with Planning on, as people come for the Gantt; an instance that had
    # people before keeps its own choice.
    if created:
        with in_workspace(db.default_workspace):
            app.state.planning.set_enabled(True)
            # API keys too; on an instance that existed before, the admin decides (spec 046).
            service.set_api_keys(True)
    # None unless the instance takes demo visitors; routes and dependencies read the switch here.
    app.state.visitors = (
        demo.DemoVisitors(
            users,
            app.state.sessions,
            app.state.live,
            app.state.planning,
            settings.tiko_demo_limit or demo.MAX_ALIVE,
            attempts,
            db.lock("demo visitors"),
        )
        if settings.tiko_demo
        else None
    )
    app.state.public_links = PublicLinks(
        app.state.boards, service.public_links, app.state.live, attempts=attempts
    )
    app.state.demo = DemoTaskProvider(storage.DemoStatusRepo(db) if settings.tiko_demo else None)

    jira_date_fields = JiraDateFields()
    jira_prefixes = JiraPrefixes()

    def jira(
        creds: JiraCredentials, wanted: Callable[[str], list[str]] | None = None
    ) -> JiraDcProvider:
        kind = JiraCloudProvider if creds.kind == "cloud" else JiraDcProvider
        return kind(lambda: creds, client, jira_date_fields, jira_prefixes, wanted)

    # Built per request from the signed-in person's own token.
    app.state.jira = jira
    app.state.check_jira = lambda creds: jira(creds).check()
    github_token = settings.github_token.get_secret_value().strip() if settings.github_token else ""
    if github_token:
        register_secret(github_token)
    # A renamed repository answers with a redirect to its new name.
    github_client = httpx.Client(
        timeout=httpx.Timeout(15.0, connect=5.0), transport=github_transport, follow_redirects=True
    )
    app.state.github_readers = GitHubReaders(github_client, github_token or None, clock)
    # Linear sends no redirects; a key must never follow one to another host.
    linear_client = httpx.Client(
        timeout=httpx.Timeout(15.0, connect=5.0), transport=linear_transport
    )
    app.state.linear_readers = LinearReaders(linear_client, clock)
    # Nor does Todoist: the token may do everything with the account.
    todoist_client = httpx.Client(
        timeout=httpx.Timeout(15.0, connect=5.0), transport=todoist_transport
    )
    app.state.todoist_readers = TodoistReaders(todoist_client, clock)
    # Who a token signs in as, asked before it is stored; by tracker.
    app.state.token_checks = {
        GITHUB: app.state.github_readers.login,
        LINEAR: app.state.linear_readers.login,
        TODOIST: app.state.todoist_readers.login,
    }
    # The reader of public repositories: guests and people without a token of their own.
    app.state.github = app.state.github_readers.shared
    if caldav_transport is None and not settings.caldav_private:
        caldav_transport = PublicTransport(resolver=resolver)
    # Redirects are followed by hand: each new address is checked before it is asked.
    app.state.caldav_readers = CalDavReaders(
        httpx.Client(timeout=httpx.Timeout(15.0, connect=5.0), transport=caldav_transport),
        settings.caldav_private,
        resolver,
        clock,
    )
    if release_feed is None and settings.update_check:
        release_feed = GitHubReleaseFeed("tiko-run/tiko", httpx.Client(timeout=5.0))
    app.state.updates = UpdateService(VERSION, release_feed if settings.update_check else None)
    # The updater sees the install folder, so it finds the database and the token only at the
    # default path; a demo instance is updated by its operator, never from the page.
    if (
        updater is None
        and settings.updater_url
        and not settings.tiko_demo
        and Path(settings.db_path) == Path(DEFAULT_DB_PATH)
    ):
        token = ensure_token(Path(settings.db_path).parent / "updater-token")
        updater = HttpUpdater(settings.updater_url, token, httpx.Client(timeout=5.0))
    hosting = (
        "railway" if settings.railway_environment_name else "render" if settings.render else None
    )
    app.state.one_click = OneClickUpdate(
        app.state.updates,
        updater,
        DumpUpdateBackups(db.size, str(Path(settings.db_path).parent)),
        VERSION,
        hosting,
    )
    if stats_sender is None:
        stats_sender = HttpStatsSender(settings.tiko_stats_url, httpx.Client(timeout=5.0))
    deploy = _deploy(settings, hosting)
    app.state.privacy = Privacy(
        storage.ServerSettingsRepo(db),
        storage.UsageCounts(db),
        stats_sender,
        VERSION,
        deploy,
        _arch(),
        updater=updater is not None,
        os=_host_os(settings),
        usage_env=settings.tiko_usage_stats,
        errors_env=settings.tiko_error_reports,
        errors_dsn=settings.tiko_error_reports_dsn,
    )
    # Turned off in the environment, the SDK is not even started.
    app.state.error_tunnel = None
    if settings.tiko_error_reports_dsn and settings.tiko_error_reports is not False:
        app.state.error_tunnel = error_reports.SentryTunnel(
            settings.tiko_error_reports_dsn, httpx.Client(timeout=5.0)
        )
        error_reports.start(
            settings.tiko_error_reports_dsn,
            app.state.privacy.errors_enabled,
            VERSION,
            deploy,
            transport=error_transport,
        )
    app.include_router(router)
    extension_jobs, app.state.ownership.rules, rooms_left.ask = extending.start(
        app, db, app.state.workspaces, found
    )
    if settings.tiko_sign_up == "open" and app.state.ownership.rules is None:
        _refuse(NO_RULES)
    app.mount("/api/v1", v1.create(app.state))
    app.state.mcp = mcp.mount(app)

    @app.get("/health", include_in_schema=False)
    def health() -> dict:
        return {"status": "ok"}

    @app.get("/ready", include_in_schema=False)
    def ready() -> JSONResponse:
        checks = {"db": db.ping()}
        status = 200 if all(checks.values()) else 503
        return JSONResponse({"ready": status == 200, "checks": checks}, status_code=status)

    @app.get("/metrics", include_in_schema=False)
    async def metrics(request: Request) -> Response:
        # The numbers tell how busy the server is: for its admin and its monitoring only.
        person = getattr(request.state, "person", None)
        if not (getattr(request.state, "scraper", False) or (person and person.server_admin)):
            raise NotFound("not found")
        live_gauges()
        await anyio.to_thread.run_sync(demo_gauges)
        # Rendering reads /proc and walks every metric: off the loop, where sockets are served.
        return await anyio.to_thread.run_sync(metrics_response)

    def live_gauges() -> None:
        # On the loop, where the rooms live.
        open_rooms, people, guests, fullest = rooms.stats()
        LIVE_ROOMS.set(open_rooms)
        LIVE_SOCKETS.labels("person").set(people)
        LIVE_SOCKETS.labels("guest").set(guests)
        LIVE_OUTBOX.set(fullest)
        PLACES_BUSY.set(places.busy)
        THREADS_BUSY.set(anyio.to_thread.current_default_thread_limiter().borrowed_tokens)

    def demo_gauges() -> None:
        # Reads the database: for a worker thread or the thread of the metrics port.
        visitors = app.state.visitors
        if visitors is not None:
            DEMO_VISITORS.set(users.demo_alive(iso(time.time())))
            DEMO_LIMIT.set(visitors.max_alive)

    return app
