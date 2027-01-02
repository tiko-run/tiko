import base64
from email.utils import parseaddr
from functools import lru_cache
from typing import Literal, NamedTuple, Self
from urllib.parse import SplitResult, parse_qsl, unquote, urlsplit

from cryptography.hazmat.primitives.serialization import load_pem_private_key
from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.domain.usage import Deploy, HostOs

# The data folder the updater of compose.release.yml shares with the API; an SQLite release
# kept its database here.
DEFAULT_DB_PATH = "data/app.db"


def _site_url(value: str) -> str:
    """The address as browsers send it in Host: lower case, without the usual port."""
    try:
        parts = urlsplit(value.strip().rstrip("/"))
        port = parts.port
    except ValueError as error:
        raise ValueError("TIKO_URL is not an address") from error
    extra = parts.path or parts.query or parts.fragment or "@" in parts.netloc
    if parts.scheme not in ("http", "https") or not parts.hostname or extra:
        raise ValueError("TIKO_URL is like https://tiko.example.com, without a path")
    host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
    usual = {"http": 80, "https": 443}[parts.scheme]
    return f"{parts.scheme}://{host}" + (f":{port}" if port and port != usual else "")


def _apple_key(value: str) -> str:
    try:
        key = base64.b64decode(value, validate=True).decode()
        load_pem_private_key(key.encode(), None)
    except (ValueError, TypeError) as error:
        raise ValueError("TIKO_APPLE_KEY is the .p8 file in base64, on one line") from error
    return key


class SmtpServer(NamedTuple):
    host: str
    port: int
    tls: Literal["implicit", "starttls", "off"]
    user: str
    password: SecretStr


def _smtp(url: str) -> SmtpServer:
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError as error:
        raise ValueError("TIKO_SMTP_URL is not an address") from error
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    plain = query.pop("tls", "") == "off"
    if parts.scheme not in ("smtp", "smtps") or not parts.hostname or query:
        raise ValueError(
            "TIKO_SMTP_URL is like smtps://user:password@smtp.example.com:465,"
            " or smtp:// for a server with STARTTLS"
        )
    if parts.scheme == "smtps":
        return _server(parts, port or 465, "implicit")
    return _server(parts, port or 587, "off" if plain else "starttls")


def _server(
    parts: SplitResult, port: int, tls: Literal["implicit", "starttls", "off"]
) -> SmtpServer:
    password = SecretStr(unquote(parts.password or ""))
    return SmtpServer(parts.hostname or "", port, tls, unquote(parts.username or ""), password)


class Settings(BaseSettings):
    # A variable left empty, as .env.example has them, means its default.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    app_name: str = "tiko"
    app_env: str = "local"
    log_level: str = "info"
    # Postgres, as the owner of tiko's database. The API switches to the roles tiko_app and
    # tiko_jobs for its work, so row-level security holds.
    database_url: str = ""
    # The database of an SQLite release, copied into Postgres once at the first start.
    db_path: str = DEFAULT_DB_PATH
    tiko_secret_key: SecretStr | None = None
    tiko_password: SecretStr | None = None
    # Holds the generated password when TIKO_PASSWORD is empty.
    password_file: str = "data/password"
    # Built-in stickers drawn once and kept; safe to empty, they are drawn again when asked for.
    sticker_cache: str = "data/stickers"
    # Set at deploy time, these win over Settings → Tracker and lock it there.
    tiko_tracker: Literal["demo", "jira"] | None = None
    jira_base_url: str | None = None
    jira_tls_verify: bool = True
    jira_ca_bundle: str | None = None
    # Optional and read-only: raises GitHub's request limit for public issues from 60 to 5000
    # an hour. It is shared by everyone, so private repositories are never read with it.
    github_token: SecretStr | None = None
    # Asks GitHub for new releases every 30 minutes to show "update available".
    update_check: bool = True
    # Daily usage counts without personal data, listed on the guide's privacy page. Empty: on,
    # and an admin turns them off in Settings → Privacy; set, it wins and locks the switch.
    tiko_usage_stats: bool | None = None
    # How tiko runs, set by the installer and the templates; empty: found from the platform.
    tiko_deploy: Deploy | None = None
    # The system the installer ran on; inside a container tiko itself sees only Linux.
    tiko_host_os: HostOs | None = None
    tiko_stats_url: str = "https://t.tiko.run/v1/events"
    # Error reports, off unless this or an admin in Settings → Privacy turns them on; set, it
    # wins and locks the switch.
    tiko_error_reports: bool | None = None
    # Where error reports go: the tiko project's Sentry (EU), or your own. A DSN only lets a
    # client send events, so it is not a secret.
    tiko_error_reports_dsn: str = "https://279c5732c5a2f0d02c6faa6a431e5b17@o4512255017091072.ingest.de.sentry.io/4512255020433489"
    # The updater service of compose.release.yml, set there; empty: no one-click update.
    updater_url: str = ""
    # Set by the platforms themselves, so About can say how to update there.
    railway_environment_name: str | None = None
    render: bool = False
    # Lets a monitoring system read /metrics with `Authorization: Bearer <token>`, no account.
    tiko_metrics_token: SecretStr | None = None
    # A second listener for /metrics, on a thread of its own, that answers the token while the
    # server is too busy to. Empty: none.
    tiko_metrics_port: int | None = Field(default=None, ge=1, le=65535)
    # API processes, one core each; the web container needs the same number to pick the process
    # of a board. Metrics of process N are on TIKO_METRICS_PORT + N.
    tiko_workers: int = Field(default=1, ge=1, le=64)
    # Set by the starter for each process, never by hand: which of them this is, and the
    # directory of the sockets they talk to each other through.
    tiko_worker: int = Field(default=0, ge=0)
    tiko_workers_dir: str | None = None
    # A directory shared with the proxy: each process also listens on <port>.sock in it.
    tiko_socket_dir: str | None = None
    # Anyone starts without an account as a demo visitor, on the demo tasks, until they sign up.
    tiko_demo: bool = False
    # Demo visitors the instance keeps at once. Empty: 500.
    tiko_demo_limit: int | None = Field(default=None, ge=1)
    # Boards a person may own, admins aside. Empty: no limit.
    tiko_board_limit: int | None = Field(default=None, ge=1)
    # Megabytes of pictures a workspace may keep. Empty: no limit, or 20 on a demo instance.
    tiko_files_quota_mb: int | None = Field(default=None, ge=1)
    # Whether Jira and CalDAV may be on a private network, such as a company's own.
    # Empty: allow, or deny on a demo instance.
    tiko_private_network: Literal["allow", "deny"] | None = None
    # The same for CalDAV alone, such as a home Nextcloud. Empty: as the line above.
    tiko_caldav_private_network: Literal["allow", "deny"] | None = None

    # Where people open tiko, like https://tiko.example.com. Letters name it, and sign-in by
    # e-mail works only there.
    tiko_url: str = ""
    # The server that sends tiko's letters: smtps://user:password@host:465, or smtp:// with
    # STARTTLS. "log:" prints them to the log instead, for work on tiko itself. Empty: no letters.
    tiko_smtp_url: SecretStr | None = None
    # Who letters are from: "tiko <tiko@example.com>".
    tiko_mail_from: str = ""
    # open: anyone makes an account and gets a workspace of their own. invite: only who was
    # invited.
    tiko_sign_up: Literal["invite", "open"] = "invite"
    # off: people sign in with codes and services only. The first admin is then the owner of
    # TIKO_ADMIN_EMAIL.
    tiko_passwords: Literal["on", "off"] = "on"
    tiko_admin_email: str = ""
    # Shown where people make an account; needed for open sign-up.
    tiko_terms_url: str = ""
    tiko_privacy_url: str = ""
    # Codes the server sends a day, so a flood of them cannot use up the mail plan.
    tiko_mail_limit: int = Field(default=1000, ge=1)

    # Apps at the services people sign in with, one pair or set for each. They need letters too.
    # Each sends people back to TIKO_URL/api/auth/services/<google, apple or github>/return.
    tiko_google_client_id: str = ""
    tiko_google_client_secret: SecretStr | None = None
    tiko_github_client_id: str = ""
    tiko_github_client_secret: SecretStr | None = None
    tiko_apple_client_id: str = ""
    tiko_apple_team_id: str = ""
    tiko_apple_key_id: str = ""
    # The .p8 file in base64, on one line.
    tiko_apple_key: SecretStr | None = None

    @property
    def services(self) -> dict[str, list[str]]:
        """Settings of the services that are set up, in the order people see them."""
        names = {
            "google": ("client_id", "client_secret"),
            "apple": ("client_id", "team_id", "key_id", "key"),
            "github": ("client_id", "client_secret"),
        }
        found = {}
        for service, parts in names.items():
            values = []
            for part in parts:
                value = getattr(self, f"tiko_{service}_{part}")
                values.append(
                    (
                        value.get_secret_value() if isinstance(value, SecretStr) else value or ""
                    ).strip()
                )
            if not any(values):
                continue
            missing = [
                f"TIKO_{service}_{part}".upper()
                for part, value in zip(parts, values, strict=True)
                if not value
            ]
            if missing:
                raise ValueError(f"sign-in with {service.title()} needs {', '.join(missing)} too")
            found[service] = values
        if "apple" in found:
            found["apple"][-1] = _apple_key(found["apple"][-1])
        return found

    @property
    def smtp(self) -> SmtpServer | Literal["log"] | None:
        url = self.tiko_smtp_url.get_secret_value().strip() if self.tiko_smtp_url else ""
        if not url:
            return None
        return "log" if url == "log:" else _smtp(url)

    @property
    def jira_private(self) -> bool:
        return (self.tiko_private_network or ("deny" if self.tiko_demo else "allow")) == "allow"

    @property
    def caldav_private(self) -> bool:
        own = self.tiko_caldav_private_network
        return own == "allow" if own else self.jira_private

    @model_validator(mode="after")
    def _database_set(self) -> Self:
        # Read in the log of an install that was updated without its installer.
        if not self.database_url:
            raise ValueError(
                "DATABASE_URL is not set: tiko keeps its data in Postgres; run the installer"
                " again to add the database, see https://docs.tiko.run/updates/"
            )
        return self

    @model_validator(mode="after")
    def _mail_complete(self) -> Self:
        if self.tiko_url:
            self.tiko_url = _site_url(self.tiko_url)
        if self.smtp is None:
            return self
        missing = [
            name
            for name, value in (
                ("TIKO_URL", self.tiko_url),
                ("TIKO_MAIL_FROM", self.tiko_mail_from),
            )
            if not value
        ]
        if missing:
            raise ValueError(f"TIKO_SMTP_URL needs {' and '.join(missing)} too")
        address = parseaddr(self.tiko_mail_from)[1]
        if "@" not in address.strip("@") or not self.tiko_mail_from.isprintable():
            raise ValueError("TIKO_MAIL_FROM is like tiko <tiko@example.com>")
        return self

    @model_validator(mode="after")
    def _services_complete(self) -> Self:
        if self.services and self.smtp is None:
            # Without a letter nobody can show that an account here and one there are theirs.
            raise ValueError("sign-in with a service needs TIKO_SMTP_URL too")
        if "apple" in self.services and not self.tiko_url.startswith("https://"):
            raise ValueError("sign-in with Apple needs https:// in TIKO_URL")
        return self

    @model_validator(mode="after")
    def _sign_up_complete(self) -> Self:
        for name in ("tiko_terms_url", "tiko_privacy_url"):
            url = getattr(self, name)
            if url and not (url.startswith("https://") and url.isprintable() and " " not in url):
                raise ValueError(f"{name.upper()} is like https://example.com/page")
        real_mail = isinstance(self.smtp, SmtpServer)
        if self.tiko_passwords == "off" and not real_mail:
            raise ValueError("TIKO_PASSWORDS=off needs a mail server in TIKO_SMTP_URL")
        if self.tiko_passwords == "off" and self.tiko_demo:
            # Whoever signs up there keeps a username and a password, and nothing else.
            raise ValueError("TIKO_PASSWORDS=off does not go with TIKO_DEMO yet")
        if self.tiko_admin_email and "@" not in self.tiko_admin_email.strip("@"):
            raise ValueError("TIKO_ADMIN_EMAIL is an e-mail address")
        if self.tiko_sign_up != "open":
            return self
        if self.tiko_demo:
            raise ValueError("TIKO_SIGN_UP=open does not go with TIKO_DEMO yet")
        needed = {
            "https:// in TIKO_URL": self.tiko_url.startswith("https://"),
            "a mail server in TIKO_SMTP_URL": real_mail,
            "TIKO_TERMS_URL": self.tiko_terms_url,
            "TIKO_PRIVACY_URL": self.tiko_privacy_url,
            # Anyone may set the address of a tracker in a workspace of their own.
            "TIKO_PRIVATE_NETWORK=deny": not self.jira_private,
            "no TIKO_CALDAV_PRIVATE_NETWORK=allow": not self.caldav_private,
        }
        if missing := [what for what, there in needed.items() if not there]:
            raise ValueError(f"TIKO_SIGN_UP=open needs {', '.join(missing)}")
        return self

    @model_validator(mode="after")
    def _metrics_ports_fit(self) -> Self:
        # Each process has a metrics port of its own, counted up from the first.
        if self.tiko_metrics_port and self.tiko_metrics_port + self.tiko_workers - 1 > 65535:
            raise ValueError("TIKO_METRICS_PORT leaves no port for every one of TIKO_WORKERS")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
