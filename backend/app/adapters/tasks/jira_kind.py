from urllib.parse import urlparse

import httpx

from app.adapters.network import (
    AddressRefused,
    Resolver,
    public_addresses,
    read_whole,
    require_https,
)
from app.domain.errors import TrackerAddressRefused, ValidationFailed
from app.domain.settings import JiraKind


def check_site(url: str, public_only: Resolver | None) -> None:
    """Refuses a Jira URL no request could use, and with `public_only` one off the internet."""
    try:
        # The parser the requests use; it is stricter than urllib's, and some names fail only
        # when the host is read.
        parsed = httpx.URL(url)
        host = parsed.host
        port = urlparse(url).port
    except (httpx.InvalidURL, ValueError) as exc:
        raise ValidationFailed(
            "base_url: expected an address like https://jira.example.com"
        ) from exc
    if parsed.userinfo:
        raise ValidationFailed("base_url: leave the user name and password out of the address")
    if public_only is None:
        return
    try:
        require_https(parsed.scheme)
        public_addresses(host, port or 443, public_only)
    except AddressRefused as exc:
        raise TrackerAddressRefused(f"base_url: {exc}") from exc


def _by_host(base_url: str) -> JiraKind:
    host = (urlparse(base_url).hostname or "").lower()
    return "cloud" if host.endswith(".atlassian.net") else "dc"


def find_kind(client: httpx.Client, base_url: str) -> tuple[JiraKind, bool]:
    """Which Jira the site is, and whether the site itself said so.

    `serverInfo` answers without a token on Cloud; a Data Center behind SSO may answer with a
    login page, which still proves the site is up and is not Cloud.
    """
    try:
        request = client.build_request(
            "GET", f"{base_url}/rest/api/2/serverInfo", headers={"Accept": "application/json"}
        )
        request.headers.pop("cookie", None)
        response = read_whole(client.send(request, stream=True))
    except Exception:  # noqa: BLE001 — a failed probe must never break the settings page
        return _by_host(base_url), False
    try:
        deployment = response.json().get("deploymentType")
    except (ValueError, AttributeError):
        deployment = None
    if isinstance(deployment, str):
        return ("cloud" if deployment.lower() == "cloud" else "dc"), True
    return _by_host(base_url), True
