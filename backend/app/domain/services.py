"""Services that say who a person is: Google, Apple, GitHub."""

import base64
import hashlib
from typing import Literal, NamedTuple, Protocol, get_args

ServiceName = Literal["google", "apple", "github"]
SERVICES: tuple[ServiceName, ...] = get_args(ServiceName)
TITLES: dict[ServiceName, str] = {"google": "Google", "apple": "Apple", "github": "GitHub"}


class Identity(NamedTuple):
    # The service's own id of the account. It stays when the address changes.
    subject: str
    email: str | None
    # The service checked that the address is theirs.
    proven: bool
    name: str | None = None


class Service(Protocol):
    name: ServiceName
    # The answer comes as a form posted from the service's page, not in the address.
    posts: bool

    def address(self, state: str, nonce: str, verifier: str) -> str:
        """Where the person goes to say yes."""
        ...

    def identity(self, code: str, nonce: str, verifier: str) -> Identity:
        """Who came back with this code. Raises ServiceFailed."""
        ...


def said_name(value: object) -> str | None:
    """A name as a service gives it, cut to what an account takes; None when there is none."""
    if not isinstance(value, str):
        return None
    return "".join(c for c in value if c.isprintable()).strip()[:64].strip() or None


class MyIdentity(NamedTuple):
    name: str
    email: str | None
    added_at: str


def challenge(verifier: str) -> str:
    """PKCE: what of the verifier is shown before the code comes back."""
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
