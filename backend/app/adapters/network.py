"""Requests to servers people name themselves: where they may go and how much they may answer."""

import ipaddress
import socket
import time
from collections.abc import Callable, Iterable, Iterator
from typing import Any

import httpcore
import httpx

# A server answer bigger than this is refused rather than read into memory.
MAX_BODY = 20 * 1024 * 1024
# The client's timeout is per read, so a server sending a byte at a time never meets it.
MAX_BODY_S = 60

Resolver = Callable[[str, int], list[str]]

_GLOBAL_V6 = ipaddress.ip_network("2000::/3")


class AddressRefused(Exception):
    """This tiko does not connect there; the message is fit to show."""


class AnswerTooBig(Exception):
    """The server sent more than `MAX_BODY`."""


def resolve_host(host: str, port: int) -> list[str]:
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(str(info[4][0]) for info in infos))


def is_public(address: str) -> bool:
    """Whether an IP address is on the public internet."""
    ip = ipaddress.ip_address(address.split("%")[0])
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is None:
            # Other ranges hold an IPv4 address inside, which may be a private one.
            return ip in _GLOBAL_V6 and ip.is_global
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def public_addresses(host: str, port: int, resolver: Resolver) -> list[str]:
    """The host's addresses, all public. A private host and an unknown one get the same answer,
    so nobody learns the names inside the network from it."""
    try:
        found = resolver(host, port)
        allowed = bool(found) and all(is_public(address) for address in found)
    except (OSError, ValueError):
        allowed = False
    if not allowed:
        raise AddressRefused(
            f"tiko connects only to servers on the internet, and {host} was not found there"
        )
    return found


def require_https(scheme: str) -> None:
    if scheme != "https":
        raise AddressRefused("a server on the internet needs https://")


class PublicOnly(httpcore.NetworkBackend):
    """Connects to the very addresses it checked, so a name cannot turn into another address
    between the check and the connection."""

    def __init__(self, resolver: Resolver, inner: httpcore.NetworkBackend) -> None:
        self._resolver = resolver
        self._inner = inner

    def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,
        local_address: str | None = None,
        socket_options: Iterable[Any] | None = None,
    ) -> httpcore.NetworkStream:
        found = public_addresses(host, port, self._resolver)
        until = None if timeout is None else time.monotonic() + timeout
        for left in range(len(found), 0, -1):
            # A silent address leaves time for the ones after it.
            share = None if until is None else max(0.1, (until - time.monotonic()) / left)
            try:
                return self._inner.connect_tcp(
                    found[-left], port, share, local_address, socket_options
                )
            except (httpcore.ConnectError, httpcore.ConnectTimeout):
                if left == 1:
                    raise
        raise AssertionError("public_addresses never answers with an empty list")


class PublicTransport(httpx.HTTPTransport):
    """https to the public internet and nowhere else. The system proxy is not used: it would
    look the name up itself, past the check."""

    def __init__(
        self,
        verify: Any = True,
        resolver: Resolver = resolve_host,
        inner: httpcore.NetworkBackend | None = None,
    ) -> None:
        context = httpx.create_ssl_context(verify=verify)
        super().__init__(verify=context)
        # httpx has no parameter for the backend. Were the field renamed, setting it would
        # silently leave the unchecked pool in use, so the start stops instead.
        if not isinstance(getattr(self, "_pool", None), httpcore.ConnectionPool):
            raise RuntimeError("this httpx version cannot be kept off private networks")
        self._pool = httpcore.ConnectionPool(
            ssl_context=context,
            max_connections=100,
            max_keepalive_connections=20,
            keepalive_expiry=5.0,
            network_backend=PublicOnly(resolver, inner or httpcore.SyncBackend()),
        )

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        require_https(request.url.scheme)
        return super().handle_request(request)


class _Timed(httpx.SyncByteStream):
    def __init__(self, stream: httpx.SyncByteStream, clock: Callable[[], float]) -> None:
        self._stream = stream
        self._clock = clock
        self._until = clock() + MAX_BODY_S

    def __iter__(self) -> Iterator[bytes]:
        # Counted here and not on decoded bytes: a compressed stream can go on without any.
        for chunk in self._stream:
            if self._clock() > self._until:
                raise httpx.ReadTimeout("the answer took too long")
            yield chunk

    def close(self) -> None:
        self._stream.close()


def read_whole(
    response: httpx.Response, clock: Callable[[], float] = time.monotonic
) -> httpx.Response:
    """A streamed answer with its body read, within `MAX_BODY` unpacked bytes and `MAX_BODY_S`."""
    try:
        if isinstance(response.stream, httpx.SyncByteStream):
            response.stream = _Timed(response.stream, clock)
        size = 0
        chunks = []
        for chunk in response.iter_bytes():
            size += len(chunk)
            if size > MAX_BODY:
                raise AnswerTooBig
            chunks.append(chunk)
    finally:
        response.close()
    # The body is already decoded, so the answer keeps no header that would decode it again.
    kept = [
        (name, value)
        for name, value in response.headers.items()
        if name.lower() not in ("content-encoding", "content-length", "transfer-encoding")
    ]
    return httpx.Response(
        response.status_code, headers=kept, content=b"".join(chunks), request=response.request
    )
