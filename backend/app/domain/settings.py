import json
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Annotated, Literal
from urllib.parse import urlparse

from pydantic import BaseModel, Field, SecretStr, StringConstraints, field_validator

from app.domain.caldav import CalDavAccount
from app.domain.errors import (
    JiraNotConfigured,
    SecretUnreadable,
    TrackerBusy,
    ValidationFailed,
)
from app.domain.places import places
from app.domain.ports import CredentialRepo, SecretBox, SettingsRepo
from app.domain.sources import credential_kinds, token_source
from app.domain.tasks import CALDAV

Provider = Literal["demo", "jira"]
TokenState = Literal["none", "set", "unreadable"]
JiraKind = Literal["dc", "cloud"]

DEFAULT_INTERVAL_S = 30
# A kind guessed while the site was unreachable is asked again after this long.
KIND_RETRY_S = 60
MAX_TYPE_ICONS = 50
# A task type's name to an icon's name; the web app knows the icons and draws its own for others.
TypeName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
MAX_CHILD_LINKS = 10
# A Jira link type and the direction read from the task, as spec 059 names link groups.
LinkGroup = Annotated[str, StringConstraints(pattern=r"^link:\d+:(in|out)$")]
IconName = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,39}$")]


def normalize_base_url(value: str) -> str:
    url = value.strip().rstrip("/")
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("expected an http(s) URL like https://jira.example.com")
    return url


def kind_by_host(base_url: str) -> JiraKind:
    """The likely kind of a site that was not asked, or did not say."""
    host = (urlparse(base_url).hostname or "").lower()
    return "cloud" if host.endswith(".atlassian.net") else "dc"


def origin(url: str) -> tuple[str, str, int | None]:
    parsed = urlparse(url)
    try:
        port = parsed.port
    except ValueError:
        # Saved by a version that did not check the port.
        port = -1
    return parsed.scheme, (parsed.hostname or "").lower(), port


def _clean(token: SecretStr | None) -> str | None:
    """Blank means "keep the stored token"; pasted tokens often carry a newline."""
    plain = token.get_secret_value().strip() if token else ""
    return plain or None


def _pack(token: str, email: str | None) -> str:
    return json.dumps({"email": email, "token": token}) if email else token


def _unpack(plain: str) -> tuple[str, str | None]:
    """A Jira Cloud secret holds the e-mail too; a bare token is stored as is."""
    if plain.startswith("{"):
        try:
            body = json.loads(plain)
            return str(body["token"]), body.get("email") or None
        except (ValueError, KeyError, TypeError):
            pass
    return plain, None


class JiraIn(BaseModel):
    base_url: str = Field(max_length=500)
    token: SecretStr | None = None
    email: str | None = Field(default=None, max_length=320)

    @field_validator("base_url")
    @classmethod
    def _url(cls, value: str) -> str:
        return normalize_base_url(value)


class SettingsIn(BaseModel):
    provider: Provider | None = None
    refresh_interval_s: int | None = Field(default=None, ge=30, le=300)
    jira: JiraIn | None = None
    # The Jira field a task's start is read from; empty goes back to finding it by name.
    jira_start_field: str | None = Field(default=None, max_length=100, pattern=r"^[\w.]*$")
    # Link directions whose tasks count as children (spec 062); replaces the whole list.
    jira_child_links: list[LinkGroup] | None = Field(default=None, max_length=MAX_CHILD_LINKS)
    public_links: bool | None = None
    api_keys: bool | None = None
    full_keys: bool | None = None
    # Replaces the whole map; names match a task's type whatever the case.
    type_icons: dict[TypeName, IconName] | None = Field(default=None, max_length=MAX_TYPE_ICONS)


class JiraView(BaseModel):
    base_url: str | None
    token_state: TokenState
    kind: JiraKind | None = None
    start_field: str | None = None
    child_links: list[str] = Field(default_factory=list)


LockedField = Literal["provider", "jira_base_url"]


class SettingsView(BaseModel):
    provider: Provider
    refresh_interval_s: int
    secret_key_configured: bool
    jira: JiraView
    # Whether board owners may make a public link.
    public_links: bool
    # Whether people may make API keys (spec 046); absent means off.
    api_keys: bool = False
    # Whether a key may change and remove everyone's work (spec 055); absent means off.
    full_keys: bool = False
    # A task type's name, lowercased, to the icon cards and Gantt rows draw for it.
    type_icons: dict[str, str] = Field(default_factory=dict)
    # Live keys in the workspace, for an admin only.
    api_keys_live: int | None = None
    # Fields set in the environment, which the API does not change.
    locked: list[LockedField] = Field(default_factory=list)


@dataclass(frozen=True)
class JiraCredentials:
    base_url: str
    token: SecretStr
    # Jira Cloud signs in with the account's e-mail next to its API token.
    email: str | None = None
    kind: JiraKind = "dc"
    # The admin's choice of the start date field; None finds it by name.
    start_field: str | None = None
    # Link groups (`link:<id>:out`) whose tasks come as children.
    child_links: tuple[str, ...] = ()


class SettingsService:
    """Instance settings (provider, Jira URL, refresh interval) and each person's own token.

    A token is stored with the URL it was entered for and is only ever sent there: when the
    admin moves the instance to another Jira, every token waits to be entered again.
    """

    def __init__(
        self,
        repo: SettingsRepo,
        credentials: CredentialRepo,
        box: SecretBox,
        secret_key_configured: bool,
        on_token: Callable[[str], None] = lambda _: None,
        on_change: Callable[[], None] = lambda: None,
        on_public_off: Callable[[], None] = lambda: None,
        on_token_change: Callable[[str, str], None] = lambda _user, _source: None,
        env: dict[LockedField, str] | None = None,
        find_kind: Callable[[str], tuple[JiraKind, bool]] = lambda _url: ("dc", True),
        check_address: Callable[[str], None] = lambda _url: None,
    ) -> None:
        self._env = env or {}
        # Asks the site which Jira it is: (kind, whether the site answered).
        self._find_kind = find_kind
        # Raises ValidationFailed for a Jira URL this instance does not connect to.
        self._check_address = check_address
        self._guessed: dict[str, tuple[JiraKind, float]] = {}
        # Sites being asked now: a site that hangs holds one request, not each that needs its kind.
        self._asked: set[str] = set()
        self._asking = threading.Lock()
        self._repo = repo
        self._credentials = credentials
        self._box = box
        self._secret_key_configured = secret_key_configured
        # Lets the log formatter mask the token wherever it might appear.
        self._on_token = on_token
        self._on_change = on_change
        # Guests already on a board must go when public links are switched off.
        self._on_public_off = on_public_off
        # What the old token read must not outlive it in the person's task cache.
        self._on_token_change = on_token_change

    def _secret(
        self, user_id: str, base_url: str | None, kind: str = "jira"
    ) -> tuple[TokenState, SecretStr | None, str | None]:
        stored = self._credentials.get(user_id, kind)
        if stored is None:
            return "none", None, None
        encrypted, token_url = stored
        if base_url is None or origin(token_url) != origin(base_url):
            return "unreadable", None, None
        try:
            token, email = _unpack(self._box.decrypt(encrypted))
        except SecretUnreadable:
            return "unreadable", None, None
        self._on_token(token)
        return "set", SecretStr(token), email

    def _token(
        self, user_id: str, base_url: str | None, kind: str = "jira"
    ) -> tuple[TokenState, SecretStr | None]:
        state, token, _ = self._secret(user_id, base_url, kind)
        return state, token

    def jira_kind(self, base_url: str | None = None, to_save: bool = False) -> JiraKind | None:
        """The kind of the instance's Jira, or of another URL an admin is testing. While the
        site is being asked it is guessed by its name; `to_save` raises TrackerBusy instead, as
        what is stored by a wrong guess stays wrong."""
        stored_url = self.base_url()
        url = base_url or stored_url
        if url is None:
            return None
        values = self._values()
        if url == stored_url and values.get("jira_kind_url") == url:
            known = values.get("jira_kind")
            if known in ("dc", "cloud"):
                return "cloud" if known == "cloud" else "dc"
        guessed = self._guessed.get(url)
        if guessed and guessed[1] > time.monotonic():
            return guessed[0]
        with self._asking:
            if url in self._asked:
                if to_save:
                    raise TrackerBusy
                return kind_by_host(url)
            self._asked.add(url)
        try:
            with places.take("setup"):
                kind, sure = self._find_kind(url)
        except TrackerBusy:
            if to_save:
                raise
            return kind_by_host(url)
        finally:
            with self._asking:
                self._asked.discard(url)
        if sure and url == stored_url:
            self._repo.set_many({"jira_kind": kind, "jira_kind_url": url})
        elif not sure:
            self._guessed[url] = (kind, time.monotonic() + KIND_RETRY_S)
        return kind

    def email(self, user_id: str) -> str | None:
        """The person's own Jira Cloud e-mail, stored with their token."""
        return self._secret(user_id, self.base_url())[2]

    def _values(self) -> dict[str, str]:
        return {**self._repo.get_all(), **self._env}

    def refresh_interval_s(self) -> int:
        return int(self._values().get("refresh_interval_s", DEFAULT_INTERVAL_S))

    def provider(self) -> Provider:
        return "jira" if self._values().get("provider") == "jira" else "demo"

    def base_url(self) -> str | None:
        return self._values().get("jira_base_url")

    def public_links(self) -> bool:
        return self._values().get("public_links") != "0"

    def api_keys(self) -> bool:
        return self._values().get("api_keys") == "1"

    def full_keys(self) -> bool:
        return self._values().get("full_keys") == "1"

    def type_icons(self) -> dict[str, str]:
        try:
            stored = json.loads(self._values().get("type_icons") or "{}")
        except ValueError:
            return {}
        return stored if isinstance(stored, dict) else {}

    @staticmethod
    def _child_links(values: Mapping[str, str | None]) -> list[str]:
        try:
            stored = json.loads(values.get("jira_child_links") or "[]")
        except ValueError:
            return []
        return [g for g in stored if isinstance(g, str)] if isinstance(stored, list) else []

    def set_api_keys(self, on: bool) -> None:
        self._repo.set_many({"api_keys": "1" if on else None})

    def token_state(self, user_id: str) -> TokenState:
        return self._token(user_id, self.base_url())[0]

    def view(self, user_id: str) -> SettingsView:
        values = self._values()
        return SettingsView(
            provider="jira" if values.get("provider") == "jira" else "demo",
            refresh_interval_s=int(values.get("refresh_interval_s", DEFAULT_INTERVAL_S)),
            secret_key_configured=self._secret_key_configured,
            jira=JiraView(
                base_url=values.get("jira_base_url"),
                token_state=self.token_state(user_id),
                kind=self.jira_kind(),
                start_field=values.get("jira_start_field") or None,
                child_links=self._child_links(values),
            ),
            public_links=values.get("public_links") != "0",
            api_keys=values.get("api_keys") == "1",
            full_keys=values.get("full_keys") == "1",
            type_icons=self.type_icons(),
            locked=sorted(self._env),
        )

    def update(self, change: SettingsIn, user_id: str) -> SettingsView:
        """Instance settings; a token in the change becomes this person's own."""
        current = self._values()
        changes_locked = (
            "provider" in self._env
            and change.provider is not None
            and change.provider != current["provider"]
        ) or (
            "jira_base_url" in self._env
            and change.jira is not None
            and change.jira.base_url != current["jira_base_url"]
        )
        if changes_locked:
            raise ValidationFailed("This is set by the server in the environment.")
        if change.jira is not None:
            # The form sends the saved URL along with every other field.
            if change.jira.base_url != current.get("jira_base_url"):
                self._check_address(change.jira.base_url)
            self._require_https_for_cloud(change.jira.base_url)
        values: dict[str, str | None] = {}
        if change.provider is not None:
            values["provider"] = change.provider
        if change.refresh_interval_s is not None:
            values["refresh_interval_s"] = str(change.refresh_interval_s)
        if change.jira is not None:
            values["jira_base_url"] = change.jira.base_url
            # A field id means nothing on another site.
            if change.jira.base_url != current.get("jira_base_url"):
                values["jira_start_field"] = None
                values["jira_child_links"] = None
        if change.jira_child_links is not None:
            links = list(dict.fromkeys(change.jira_child_links))
            values["jira_child_links"] = json.dumps(links) if links else None
        if change.jira_start_field is not None:
            values["jira_start_field"] = change.jira_start_field or None
        if change.public_links is not None:
            values["public_links"] = "1" if change.public_links else "0"
        if change.api_keys is not None:
            values["api_keys"] = "1" if change.api_keys else None
        if change.full_keys is not None:
            values["full_keys"] = "1" if change.full_keys else None
        if change.type_icons is not None:
            icons = {name.lower(): icon for name, icon in change.type_icons.items()}
            values["type_icons"] = json.dumps(icons, sort_keys=True) if icons else None
        self._repo.set_many(values)
        if change.jira is not None and (plain := _clean(change.jira.token)) is not None:
            self.set_token(user_id, SecretStr(plain), change.jira.email)
        if change.public_links is False:
            self._on_public_off()
        self._on_change()
        return self.view(user_id)

    def set_token(self, user_id: str, token: SecretStr, email: str | None = None) -> TokenState:
        plain = _clean(token)
        url = self.base_url()
        if plain is None:
            raise ValidationFailed("token: enter your personal access token")
        if url is None:
            raise JiraNotConfigured("An admin sets the Jira URL in Settings first.")
        email = self._email_to_save(user_id, url, email)
        self._credentials.set(user_id, "jira", self._box.encrypt(_pack(plain, email)), url)
        self._on_token_change(user_id, "jira")
        self._on_token(plain)
        self._on_change()
        return self.token_state(user_id)

    def remove_token(self, user_id: str) -> None:
        self._credentials.delete(user_id, "jira")
        self._on_token_change(user_id, "jira")
        self._on_change()

    def token_stamps(self, user_id: str) -> dict[str, str | None]:
        """The person's stored tokens by tracker, as stamps that change whenever a token does,
        or the address it is sent to."""
        # Encryption is salted, so even the same token entered again stores a new value.
        stamps = {
            kind: stored[0] if (stored := self._credentials.get(user_id, kind)) else None
            for kind in credential_kinds()
        }
        # The others keep their address with the token or have only one.
        if stamps.get("jira"):
            stamps["jira"] = f"{stamps['jira']} {self.base_url()}"
        return stamps

    def token_states(self, user_id: str) -> dict[str, TokenState]:
        """The state of every credential the person may store, by tracker."""
        states: dict[str, TokenState] = {}
        for kind in credential_kinds():
            if kind == "jira":
                states[kind] = self.token_state(user_id)
            elif kind == CALDAV:
                states[kind] = self.caldav_account(user_id)[0]
            else:
                states[kind] = self.source_token_state(user_id, kind)
        return states

    def source_token_state(self, user_id: str, source: str) -> TokenState:
        found = token_source(source)
        return self._token(user_id, found.token_url, source)[0]

    def source_token(self, user_id: str, source: str) -> SecretStr | None:
        """The person's own token for the tracker, or None when they have none that can be read."""
        found = token_source(source)
        return self._token(user_id, found.token_url, source)[1]

    def set_source_token(self, user_id: str, source: str, token: SecretStr) -> TokenState:
        found = token_source(source)
        plain = _clean(token)
        if plain is None:
            raise ValidationFailed("token: enter your personal access token")
        self._credentials.set(user_id, source, self._box.encrypt(plain), found.token_url)
        self._on_token_change(user_id, source)
        self._on_token(plain)
        self._on_change()
        return self.source_token_state(user_id, source)

    def connect_source_token(
        self,
        user_id: str,
        source: str,
        token: SecretStr,
        checks: Mapping[str, Callable[[str], str]],
    ) -> str:
        """Stores the token once its tracker accepts it; answers who the token signs in as."""
        found = token_source(source)
        plain = _clean(token)
        if plain is None:
            raise ValidationFailed("token: enter your personal access token")
        # A token its tracker does not accept is not stored.
        who = checks[found.id](plain)
        self.set_source_token(user_id, found.id, SecretStr(plain))
        return who

    def remove_source_token(self, user_id: str, source: str) -> None:
        token_source(source)
        self._credentials.delete(user_id, source)
        self._on_token_change(user_id, source)
        self._on_change()

    def _require_https_for_cloud(self, url: str) -> None:
        # Basic auth carries the e-mail and token in every request, readable on plain HTTP.
        if urlparse(url).scheme != "https" and self.jira_kind(url) == "cloud":
            raise ValidationFailed("base_url: Jira Cloud needs an https:// address")

    def _email_to_save(self, user_id: str, url: str, email: str | None) -> str | None:
        """The e-mail given, else the stored one. Only Jira Cloud needs it, but a Cloud site
        that does not answer may pass for Data Center, so it is kept for either."""
        found = (email or "").strip() or self._secret(user_id, url)[2]
        if not found and self.jira_kind(url, to_save=True) == "cloud":
            raise ValidationFailed("email: enter the e-mail of your Atlassian account")
        return found

    def jira_credentials(
        self,
        user_id: str,
        base_url: str | None = None,
        token: SecretStr | None = None,
        email: str | None = None,
    ) -> JiraCredentials:
        """This person's credentials, each overridable (used to test before saving)."""
        stored_url = self.base_url()
        try:
            url = normalize_base_url(base_url) if base_url else stored_url
        except ValueError as exc:
            raise ValidationFailed(str(exc)) from exc
        if url and url != stored_url:
            self._check_address(url)
        plain = _clean(token)
        stored_email: str | None = None
        if plain is not None:
            self._on_token(plain)
            secret: SecretStr | None = SecretStr(plain)
            if url and (not stored_url or origin(url) == origin(stored_url)):
                stored_email = self._secret(user_id, url)[2]
        else:
            if url and stored_url and origin(url) != origin(stored_url):
                raise JiraNotConfigured("Enter the token for this Jira URL.")
            state, secret, stored_email = self._secret(user_id, url)
            if state == "unreadable":
                raise JiraNotConfigured(
                    "Your stored token does not work here any more. Enter it again in Settings."
                )
        if not url:
            raise JiraNotConfigured("An admin sets the Jira URL in Settings first.")
        if secret is None:
            raise JiraNotConfigured("Connect your Jira token in Settings → Connections.")
        # The choice belongs to the site it was made on, not to one an admin is testing.
        values = self._values()
        same_site = url == stored_url
        start_field = values.get("jira_start_field") if same_site else None
        child_links = tuple(self._child_links(values)) if same_site else ()
        kind = self.jira_kind(url) or "dc"
        if kind == "dc":
            return JiraCredentials(
                base_url=url, token=secret, start_field=start_field, child_links=child_links
            )
        self._require_https_for_cloud(url)
        cloud_email = (email or "").strip() or stored_email
        if not cloud_email and plain is not None:
            raise ValidationFailed("email: enter the e-mail of your Atlassian account")
        if not cloud_email:
            raise JiraNotConfigured(
                "Jira Cloud needs your Atlassian e-mail too. Enter it with your token in"
                " Settings → Connections."
            )
        return JiraCredentials(
            base_url=url,
            token=secret,
            email=cloud_email,
            kind="cloud",
            start_field=start_field,
            child_links=child_links,
        )

    def caldav_account(self, user_id: str) -> tuple[TokenState, CalDavAccount | None]:
        """The person's own CalDAV account."""
        # The address is stored with the password, so no instance setting can send it elsewhere.
        stored = self._credentials.get(user_id, CALDAV)
        if stored is None:
            return "none", None
        try:
            body = json.loads(self._box.decrypt(stored[0]))
            account = CalDavAccount(
                address=str(body["address"]),
                username=str(body["username"]),
                password=SecretStr(str(body["password"])),
                hidden=frozenset(str(item) for item in body.get("hidden") or []),
            )
        except (SecretUnreadable, ValueError, KeyError, TypeError):
            return "unreadable", None
        self._on_token(account.password.get_secret_value())
        return "set", account

    def set_caldav(self, user_id: str, account: CalDavAccount) -> None:
        password = account.password.get_secret_value()
        body = {
            "address": account.address,
            "username": account.username,
            "password": password,
            "hidden": sorted(account.hidden),
        }
        self._credentials.set(user_id, CALDAV, self._box.encrypt(json.dumps(body)), account.address)
        self._on_token(password)

    def connect_caldav(self, user_id: str, account: CalDavAccount) -> None:
        """A new or changed account: what the old one read leaves the person's cache."""
        self.set_caldav(user_id, account)
        self._on_token_change(user_id, CALDAV)
        self._on_change()

    def remove_caldav(self, user_id: str) -> None:
        self._credentials.delete(user_id, CALDAV)
        self._on_token_change(user_id, CALDAV)
        self._on_change()
