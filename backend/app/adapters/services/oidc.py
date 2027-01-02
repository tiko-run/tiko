"""What Google and Apple share: a signed token that says who came."""

import hmac
import threading
import time
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from app.domain.errors import ServiceFailed

KEYS_TTL_S = 3600.0
# A token with a key we do not know asks for the keys again, but not more often than this.
KEYS_AGAIN_S = 60.0
# How far the clocks may be apart.
LEEWAY_S = 60


def asked[T: (dict, list)](
    client: httpx.Client, method: str, url: str, kind: type[T] = dict, **kwargs: Any
) -> T:
    """The JSON of an answer, an object unless a list is asked for. What a service says about an
    error stays out of the log: it may repeat the code or the secret."""
    try:
        response = client.request(method, url, **kwargs)
        body = response.json()
    except (httpx.HTTPError, ValueError) as error:
        raise ServiceFailed(f"{httpx.URL(url).host}: {type(error).__name__}") from error
    if response.status_code != 200:
        raise ServiceFailed(f"{httpx.URL(url).host} answered {response.status_code}")
    if not isinstance(body, kind):
        raise ServiceFailed(f"{httpx.URL(url).host} answered with something else")
    return body


class SigningKeys:
    """The public keys a service signs with, kept for an hour."""

    def __init__(self, client: httpx.Client, url: str) -> None:
        self._client = client
        self._url = url
        self._lock = threading.Lock()
        self._keys: dict[str, jwt.PyJWK] = {}
        self._read_at = float("-inf")

    def find(self, kid: str | None) -> jwt.PyJWK:
        now = time.monotonic()
        with self._lock:
            key, age = self._keys.get(kid or ""), now - self._read_at
        if key is None and age > KEYS_AGAIN_S or age > KEYS_TTL_S:
            body = asked(self._client, "GET", self._url)
            try:
                read = {k.key_id: k for k in jwt.PyJWKSet.from_dict(body).keys if k.key_id}
            except (jwt.PyJWTError, AttributeError, TypeError) as error:
                raise ServiceFailed("the keys of the service cannot be read") from error
            with self._lock:
                self._keys, self._read_at = read, now
            key = read.get(kid or "")
        if key is None:
            raise ServiceFailed("the token is signed with an unknown key")
        return key


def claims(
    token: object, keys: SigningKeys, audience: str, issuers: list[str], nonce: str
) -> dict[str, Any]:
    """What the token says, once its signature, issuer, audience, time and nonce are right."""
    if not isinstance(token, str):
        raise ServiceFailed("there is no id_token")
    try:
        key = keys.find(jwt.get_unverified_header(token).get("kid"))
        said = jwt.decode(
            token,
            key,
            # Named here, never taken from the token.
            algorithms=["RS256"],
            audience=audience,
            issuer=issuers,
            leeway=LEEWAY_S,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except jwt.PyJWTError as error:
        raise ServiceFailed(f"the token is not right: {type(error).__name__}") from error
    if not hmac.compare_digest(str(said.get("nonce", "")).encode(), nonce.encode()):
        raise ServiceFailed("the token is for another sign-in")
    return said


def email_of(said: dict[str, Any]) -> tuple[str | None, bool]:
    email = said.get("email")
    # Apple writes the flag as a word.
    proven = said.get("email_verified") in (True, "true")
    return (email, proven) if isinstance(email, str) and email else (None, False)


def with_query(url: str, **params: str) -> str:
    return f"{url}?{urlencode(params)}"
