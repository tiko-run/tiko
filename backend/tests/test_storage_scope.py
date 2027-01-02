"""FR-001 of spec 076: storage without a workspace fails, and what runs without one is named."""

import inspect
from unittest.mock import MagicMock

import pytest

from app.adapters.storage import postgres as pg
from app.domain.workspaces import WorkspaceMissing

# Global tables, or jobs over the whole server. A method goes here only when it reads and writes
# no workspace's rows, or means those of all of them.
WITHOUT_WORKSPACE = {
    "PgWorkspaces": {
        "of_board",
        "of_public_token",
        "of_person",
        "role_in",
        "is_open",
        "name",
        "given_name",
        "rename",
    },
    "PgServerSettingsRepo": {"get_all", "set_many"},
    "PgUsageCounts": {"people", "boards", "boards_active", "sources"},
    "PgAttempts": {"recent", "add", "add_under", "forget", "spend", "drop"},
    "PgKnownBrowsers": {"add", "owner", "forget"},
    "PgSessionRepo": {
        "add",
        "get",
        "delete",
        "delete_for_user",
        "delete_expired",
        "prove",
        "proven_at",
    },
    # Someone signing in has no workspace yet.
    "PgFlowRepo": {
        "add",
        "get",
        "answered",
        "came",
        "confirm",
        "first_code",
        "new_code",
        "take_try",
        "use",
        "purge",
    },
    "PgIdentityRepo": {"owner", "add", "of", "remove"},
    # The account, not a place in a workspace.
    "PgUserRepo": {
        "count",
        "find",
        "by_email",
        "email",
        "set_email",
        "add_newcomer",
        "reachable_admin",
        "update",
        "set_password",
        "set_disabled",
        "settle_owners",
        "accounts",
        "account",
        "touch_sign_in",
        "touch_demo",
        "sign_up_demo",
        "demo_alive",
        "delete_unused_members",
        "delete_expired_demo",
        "evict_untouched_demo",
        # These read the oldest workspace of the person, then name the one they write to.
        "create_workspace",
        "join",
        # A closed workspace is in no address: its owner names it, or its time is over.
        "reopen_workspace",
        "closed_workspaces",
        "closed_for_good",
        "erase_workspace",
    },
    # Whoever holds a link has no workspace yet.
    "PgInviteRepo": {"find_open", "led_to", "consume", "unconsume"},
    # Keys and webhooks are found by their secret; the workspace is an argument of the rest.
    "PgApiKeyRepo": {
        "add",
        "get",
        "list",
        "count_live",
        "count_workspace_live",
        "end",
        "end_for_person",
        "touch",
        "chosen_boards",
        "add_board",
        "purge",
    },
    "PgWebhookRepo": {"add", "list", "by_hash", "update", "set_secret", "remove"},
    # Housekeeping.
    "PgBoardRepo": {"purge_trashed"},
    "PgFolderRepo": {"forget_unreachable"},
    "PgBoardCopies": {"purge"},
    "PgUnusedFiles": {"clean"},
}


class Ran(Exception):
    """The method got as far as a transaction."""


class Watched:
    """A database that stops every method where it would start to work."""

    default_workspace = "never this one"

    def transaction(self, workspace, kind=None):
        # The default one is what a forgotten workspace used to fall back to.
        forgotten = workspace in (None, self.default_workspace)
        raise Ran("without" if forgotten else "named")

    def jobs(self):
        raise Ran("without")


def outcome(repo: object, name: str) -> str:
    method = getattr(repo, name)
    args = [MagicMock(name=p) for p in inspect.signature(method).parameters.values()]
    try:
        method(*args)
    except Ran as ran:
        return str(ran)
    except WorkspaceMissing:
        return "refused"
    return "nothing"


# Without the second names the module exports them under.
REPOS = [
    cls
    for name, cls in inspect.getmembers(pg, inspect.isclass)
    if cls.__module__ == pg.__name__
    and "db" in inspect.signature(cls).parameters
    and name == cls.__name__
    and not name.startswith("_")
]


@pytest.mark.parametrize("repo", REPOS, ids=lambda cls: cls.__name__)
def test_a_method_without_a_workspace_fails_or_is_named_here(repo):
    methods = [n for n, _ in inspect.getmembers(repo, inspect.isfunction) if not n.startswith("_")]
    found = {name: outcome(repo(Watched()), name) for name in methods if name != "scoped"}
    assert {n for n, o in found.items() if o == "without"} == WITHOUT_WORKSPACE.get(
        repo.__name__, set()
    )
    # A method that reaches no transaction proves nothing: give it arguments that do.
    assert [n for n, o in found.items() if o == "nothing"] == []


def test_the_list_names_only_what_exists():
    assert WITHOUT_WORKSPACE.keys() <= {repo.__name__ for repo in REPOS}
