"""Connections kept on the public internet, and answers kept within bounds."""

import gzip
import ssl
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpcore
import httpx
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.adapters import network
from app.adapters.network import (
    MAX_BODY,
    AddressRefused,
    AnswerTooBig,
    PublicTransport,
    is_public,
    read_whole,
)
from app.adapters.tasks.caldav import CalDavHttp, CalDavReader
from app.adapters.tasks.jira_dc import JiraDcProvider
from app.config import Settings
from app.domain.caldav import CalDavAccount, normalize_address
from app.domain.errors import (
    CalDavAddressRefused,
    JiraUnavailable,
    JiraUnreachable,
    TrackerUnavailable,
)
from app.domain.settings import JiraCredentials
from app.main import create_app
from tests.caldav_fake import PASSWORD as CALDAV_PASSWORD
from tests.caldav_fake import USER, FakeCalDav
from tests.conftest import PASSWORD, signed_in
from tests.jira_fake import TOKEN, FakeJira

PUBLIC = "93.184.216.34"
PUBLIC_TOO = "93.184.216.35"
ONE, OTHER = "one.example.com", "other.example.com"


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.0.0.1",
        "172.16.0.1",
        "192.168.1.1",
        "100.64.0.1",
        "169.254.169.254",
        "0.0.0.0",
        "224.0.0.1",
        "239.1.1.1",
        "240.0.0.1",
        "255.255.255.255",
        "192.0.0.192",
        "198.18.0.1",
        "::1",
        "::",
        "::ffff:10.0.0.1",
        "::ffff:127.0.0.1",
        "::10.0.0.1",
        "::ffff:0:a00:1",
        "64:ff9b::a00:1",
        "64:ff9b:1::a00:1",
        "2002:a00:1::",
        "2001:0:a00:1::",
        "2001:db8::1",
        "5f00::1",
        "fd00:ec2::254",
        "fe80::1",
        "fe80::1%eth0",
        "fec0::1",
        "ff02::1",
        "ff0e::1",
    ],
)
def test_an_address_off_the_internet_is_not_public(address):
    assert not is_public(address)


@pytest.mark.parametrize("address", ["8.8.8.8", PUBLIC, "2606:4700::1111", "::ffff:8.8.8.8"])
def test_an_address_on_the_internet_is_public(address):
    assert is_public(address)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128
    connections = 0

    def get_request(self):
        self.connections += 1
        return super().get_request()

    def handle_error(self, *_):
        pass


class Answer(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, *_):
        pass


@pytest.fixture(scope="module")
def certificate(tmp_path_factory):
    """A certificate for ONE alone, and its key."""
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, ONE)])
    now = datetime.now(UTC)
    made = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName(ONE)]), critical=False)
        .sign(key, hashes.SHA256())
    )
    folder = tmp_path_factory.mktemp("tls")
    cert, private = folder / "one.crt", folder / "one.key"
    cert.write_bytes(made.public_bytes(serialization.Encoding.PEM))
    private.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    return cert, private


@pytest.fixture
def server(certificate):
    found = Server(("127.0.0.1", 0), Answer)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(*certificate)
    found.socket = context.wrap_socket(
        found.socket, server_side=True, do_handshake_on_connect=False
    )
    threading.Thread(target=found.serve_forever, daemon=True).start()
    yield found
    found.shutdown()
    found.server_close()


class Internet(httpcore.NetworkBackend):
    """Takes every public address to the local server; `silent` ones never answer."""

    def __init__(self, silent: tuple[str, ...] = ()) -> None:
        self.silent = silent
        self.asked: list[str] = []
        self.timeouts: list[float | None] = []

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        self.asked.append(host)
        self.timeouts.append(timeout)
        if host in self.silent:
            raise httpcore.ConnectTimeout("silent")
        return httpcore.SyncBackend().connect_tcp("127.0.0.1", port, timeout)


@pytest.fixture
def client_to(certificate):
    def make(resolver, inner=None) -> httpx.Client:
        trusted = ssl.create_default_context(cafile=str(certificate[0]))
        return httpx.Client(transport=PublicTransport(trusted, resolver, inner))

    return make


def test_a_private_address_gets_no_connection(server, client_to):
    client = client_to(lambda *_: ["127.0.0.1"])
    with pytest.raises(AddressRefused):
        client.get(f"https://{ONE}:{server.server_port}/")
    with pytest.raises(AddressRefused):
        client.get(f"https://127.0.0.1:{server.server_port}/")
    assert server.connections == 0
    assert client._transport._pool.connections == []


def test_one_private_address_among_public_ones_is_enough_to_refuse(server, client_to):
    internet = Internet()
    client = client_to(lambda *_: [PUBLIC, "10.0.0.1"], internet)
    with pytest.raises(AddressRefused):
        client.get(f"https://{ONE}:{server.server_port}/")
    assert internet.asked == []


def test_a_name_that_moves_to_a_private_address_is_refused(server, client_to):
    answers = iter([[PUBLIC], ["127.0.0.1"]])
    client = client_to(lambda *_: next(answers), Internet())
    url = f"https://{ONE}:{server.server_port}/"
    assert client.get(url, headers={"Connection": "close"}).status_code == 200
    with pytest.raises(AddressRefused):
        client.get(url)
    assert server.connections == 1


def test_a_silent_address_leaves_time_for_the_next_one(server, client_to):
    internet = Internet(silent=(PUBLIC,))
    client = client_to(lambda *_: [PUBLIC, PUBLIC_TOO], internet)
    assert client.get(f"https://{ONE}:{server.server_port}/", timeout=4).text == "ok"
    assert internet.asked == [PUBLIC, PUBLIC_TOO]
    assert internet.timeouts[0] <= 2


def test_plain_http_is_refused(server, client_to):
    client = client_to(lambda *_: [PUBLIC], Internet())
    with pytest.raises(AddressRefused, match="https"):
        client.get(f"http://{ONE}:{server.server_port}/")
    assert server.connections == 0


def test_the_system_proxy_is_not_used(server, client_to, monkeypatch):
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:9")
    client = client_to(lambda *_: [PUBLIC], Internet())
    assert client.get(f"https://{ONE}:{server.server_port}/").text == "ok"


def test_a_connection_made_for_one_name_never_serves_another(server, client_to):
    client = client_to(lambda *_: [PUBLIC], Internet())

    def ask(n: int) -> tuple[str, bool]:
        name = (ONE, OTHER)[n % 2]
        try:
            return name, client.get(f"https://{name}:{server.server_port}/").is_success
        except httpx.ConnectError:
            return name, False

    with ThreadPoolExecutor(16) as pool:
        assert Counter(pool.map(ask, range(400))) == {(ONE, True): 200, (OTHER, False): 200}


def test_a_renamed_pool_stops_the_start(monkeypatch):
    monkeypatch.setattr(httpx.HTTPTransport, "__init__", lambda self, **_: None)
    with pytest.raises(RuntimeError):
        PublicTransport()


def jira_on(handler) -> JiraDcProvider:
    creds = JiraCredentials(base_url="https://jira.example.com", token=SecretStr(TOKEN))
    client = httpx.Client(transport=httpx.MockTransport(handler))
    return JiraDcProvider(lambda: creds, client)


def caldav_on(handler) -> CalDavReader:
    http = CalDavHttp(
        httpx.Client(transport=httpx.MockTransport(handler)), True, lambda *_: [PUBLIC]
    )
    return CalDavReader(
        http, CalDavAccount(normalize_address("cloud.example.com"), "ann", SecretStr("x"))
    )


TOO_BIG = [
    lambda _: httpx.Response(200, content=b"x" * (MAX_BODY + 1)),
    lambda _: httpx.Response(
        200,
        headers={"content-encoding": "gzip"},
        content=iter([gzip.compress(b"x" * (MAX_BODY + 1))]),
    ),
]


@pytest.mark.parametrize("answer", TOO_BIG, ids=["plain", "packed"])
def test_an_answer_too_big_is_dropped(answer):
    with pytest.raises(JiraUnavailable, match="too much"):
        jira_on(answer).check()
    with pytest.raises(TrackerUnavailable, match="too much"):
        caldav_on(answer).check()


def test_the_largest_answer_allowed_is_read():
    request = httpx.Request("GET", "https://jira.example.com/")
    whole = httpx.Response(200, content=iter([b"x" * MAX_BODY]), request=request)
    assert len(read_whole(whole).content) == MAX_BODY
    with pytest.raises(AnswerTooBig):
        read_whole(httpx.Response(200, content=iter([b"x" * MAX_BODY, b"x"]), request=request))


def test_an_answer_that_never_ends_is_given_up():
    now = [0.0]

    def drip():
        # An empty gzip block: bytes keep coming and unpack to nothing.
        yield gzip.compress(b"")[:10]
        while True:
            now[0] += 10
            yield b"\x00\x00\x00\xff\xff"

    response = httpx.Response(
        200,
        headers={"content-encoding": "gzip"},
        content=drip(),
        request=httpx.Request("GET", "https://jira.example.com/"),
    )
    with pytest.raises(httpx.ReadTimeout):
        read_whole(response, lambda: now[0])
    assert now[0] == 70


@pytest.mark.parametrize(
    "start", [b"HTTP/1.1 200 OK\r\nX-Slow: ", b""], ids=["headers", "continue"]
)
def test_headers_that_never_end_are_given_up(server, client_to, monkeypatch, start):
    """A byte at a time keeps every single read in time."""
    monkeypatch.setattr(network, "MAX_ANSWER_S", 0.5)

    def drip(self):
        self.wfile.write(start)
        for _ in range(100):
            self.wfile.write(b"x" if start else b"HTTP/1.1 100 Continue\r\n\r\n")
            time.sleep(0.05)

    monkeypatch.setattr(Answer, "do_GET", drip)
    client = client_to(lambda *_: [PUBLIC], Internet())
    began = time.monotonic()
    with pytest.raises(httpx.ReadTimeout):
        client.get(f"https://{ONE}:{server.server_port}/")
    assert time.monotonic() - began < 2


def test_an_answer_packed_twice_is_not_unpacked():
    packed = gzip.compress(gzip.compress(b"x" * MAX_BODY))

    def answer(_):
        headers = {"content-encoding": "gzip, gzip"}
        return httpx.Response(200, headers=headers, content=iter([packed]))

    with pytest.raises(JiraUnreachable):
        jira_on(answer).check()


def test_a_header_in_another_alphabet_is_read():
    def answer(_):
        body = b'{"displayName": "Zo\xc3\xab"}'
        headers = [(b"X-AUSERNAME", "Zoë Яна".encode())]
        return httpx.Response(200, headers=headers, content=body)

    assert jira_on(answer).check() == "Zoë"


@pytest.mark.parametrize("sends", ["redirect", "href"])
def test_a_crooked_address_from_the_server_is_a_tracker_error(sends):
    def answer(_):
        if sends == "redirect":
            return httpx.Response(301, headers={"location": "https://[bad/"})
        body = (
            '<d:multistatus xmlns:d="DAV:"><d:response><d:href>https://[bad/</d:href>'
            "</d:response></d:multistatus>"
        )
        return httpx.Response(207, text=body)

    with pytest.raises(TrackerUnavailable):
        caldav_on(answer).check()


def test_an_answer_that_does_not_unpack_is_an_unreachable_tracker():
    def broken(_):
        return httpx.Response(200, headers={"content-encoding": "gzip"}, content=iter([b"no gzip"]))

    with pytest.raises(JiraUnreachable):
        jira_on(broken).check()
    with pytest.raises(TrackerUnavailable):
        caldav_on(broken).check()


def test_a_jira_session_of_one_person_never_reaches_another():
    seen = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers.get("cookie"))
        return httpx.Response(
            200, json={"displayName": "Ann"}, headers={"set-cookie": "JSESSIONID=ann; Path=/"}
        )

    provider = jira_on(answer)
    provider.check()
    provider.check()
    assert seen == [None, None]


def test_a_redirect_cannot_replace_the_sign_in():
    seen = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.userinfo, request.headers["authorization"]))
        if len(seen) == 1:
            to = "https://eve:pw@cloud.example.com/dav/"
            return httpx.Response(301, headers={"location": to})
        return httpx.Response(401)

    with pytest.raises(TrackerUnavailable):
        caldav_on(answer).check()
    assert len(seen) > 1
    assert len(set(seen)) == 1


@pytest.mark.parametrize(
    ("settings", "jira", "caldav"),
    [
        ({}, True, True),
        ({"tiko_demo": True}, False, False),
        ({"tiko_private_network": "deny"}, False, False),
        ({"tiko_private_network": "allow", "tiko_demo": True}, True, True),
        ({"tiko_caldav_private_network": "deny"}, True, False),
        ({"tiko_private_network": "deny", "tiko_caldav_private_network": "allow"}, False, True),
    ],
)
def test_who_may_reach_a_private_network(settings, jira, caldav):
    found = Settings(db_path=":memory:", **settings)
    assert (found.jira_private, found.caldav_private) == (jira, caldav)


KEY = "test-secret-key-of-thirty-two-ch"
INSIDE, NOWHERE = "https://db.example.com", "https://nowhere.example.com"


def resolver(host: str, _port: int) -> list[str]:
    if host in ("db.example.com", "127.0.0.1"):
        return ["127.0.0.1"]
    if host == "jira.example.com":
        return [PUBLIC]
    raise OSError("unknown host")


@pytest.fixture
def denying():
    settings = Settings(db_path=":memory:", tiko_secret_key=KEY, tiko_private_network="deny")
    return signed_in(create_app(settings, resolver=resolver))


def save(client, url: str, **more):
    return client.put("/api/settings", json={"provider": "jira", "jira": {"base_url": url}} | more)


def same(response, url: str) -> tuple[int, str]:
    return response.status_code, response.text.replace(httpx.URL(url).host, "HOST")


def test_a_private_jira_is_not_saved_and_looks_like_an_unknown_one(denying):
    answers = set()
    for url in (INSIDE, NOWHERE):
        saved = save(denying, url)
        assert saved.status_code == 422
        assert saved.json()["error"]["code"] == "tracker_address_refused"
        tested = denying.post("/api/settings/jira/test", json={"base_url": url, "token": TOKEN})
        answers |= {same(saved, url), same(tested, url)}
    assert len(answers) == 1
    assert denying.get("/api/settings").json()["jira"]["base_url"] is None


def test_plain_http_jira_is_not_saved(denying):
    saved = save(denying, "http://jira.example.com")
    assert saved.status_code == 422
    assert "https://" in saved.json()["error"]["message"]


def test_a_private_caldav_looks_like_an_unknown_one(denying):
    account = {"username": "ann", "password": "made-up"}
    answers = {
        same(denying.put("/api/me/caldav", json=account | {"address": url}), url)
        for url in (INSIDE, NOWHERE)
    }
    ((status, text),) = answers
    assert status == 422 and "caldav_address_refused" in text


JIRA_CARD = {"key": "DEV-1", "source": "jira"}
CALDAV_CARD = {"key": "task-1", "source": "caldav"}
# Every request a person can make that reads from Jira or CalDAV: what it asks, and of whom.
READS = [
    ("POST", "/api/settings/jira/test", {}, "jira"),
    ("GET", "/api/settings/jira/date-fields", None, "jira"),
    ("GET", "/api/settings/jira/link-types", None, "jira"),
    ("GET", "/api/me/tasks/jira", None, "jira"),
    ("GET", "/api/me/tasks/caldav", None, "caldav"),
    ("GET", "/api/me/caldav/lists", None, "caldav"),
    ("PUT", "/api/me/caldav/lists", {"hidden": []}, "caldav"),
    ("GET", "/api/planning/field-sources/jira/fields", None, "jira"),
    ("POST", "/api/tasks/resolve", {"ref": "DEV-2"}, "jira"),
    ("POST", "/api/tasks/search", {"jql": "project = DEV"}, "jira"),
    ("POST", "/api/tasks/relations", {"tasks": [JIRA_CARD]}, "jira"),
    ("POST", "/api/tasks/caldav", {"query": "milk"}, "caldav"),
    ("POST", "/api/boards/{board}/refresh", None, "jira"),
    ("POST", "/api/boards/{board}/refresh", None, "caldav"),
    ("POST", "/api/v1/tasks/search", {"source": "jira", "query": "project = DEV"}, "jira"),
    ("POST", "/api/v1/tasks/search", {"source": "caldav", "query": "milk"}, "caldav"),
]


def card(number: int, task: dict) -> dict:
    place = {"x": number * 400, "y": 0}
    return {"id": f"c{number}", "type": "task_card", "position": place, "data": task}


def test_trackers_saved_before_get_no_connection_from_any_route(server):
    """The addresses were saved before the instance turned private networks off."""
    hosts = {"jira": "jira.inside.example.com", "caldav": "cal.inside.example.com"}
    urls = {kind: f"https://{host}:{server.server_port}" for kind, host in hosts.items()}
    settings = {"db_path": ":memory:", "tiko_secret_key": KEY}
    before = signed_in(
        create_app(
            Settings(**settings),
            jira_transport=httpx.MockTransport(FakeJira()),
            caldav_transport=httpx.MockTransport(FakeCalDav()),
            resolver=lambda *_: ["127.0.0.1"],
        )
    )
    jira = {"base_url": urls["jira"], "token": TOKEN}
    assert before.put("/api/settings", json={"provider": "jira", "jira": jira}).is_success
    account = {"address": urls["caldav"], "username": USER, "password": CALDAV_PASSWORD}
    assert before.put("/api/me/caldav", json=account).is_success
    board = before.post("/api/boards", json={"name": "Home"}).json()["id"]
    nodes = [card(n, t | {"collapsed": False}) for n, t in enumerate((JIRA_CARD, CALDAV_CARD))]
    doc = {"version": 1, "doc": {"nodes": nodes, "edges": []}}
    assert before.put(f"/api/boards/{board}", json=doc).is_success
    key = before.post("/api/me/api-keys", json={"name": "Key", "password": PASSWORD}).json()

    asked: list[str] = []

    def inside(host: str, _port: int) -> list[str]:
        asked.append(host)
        return ["127.0.0.1"]

    for method, path, body, kind in READS:
        # A fresh app each time, so nothing is answered from memory.
        app = create_app(Settings(**settings, tiko_private_network="deny"), resolver=inside)
        if path.startswith("/api/v1"):
            client = TestClient(app, headers={"Authorization": f"Bearer {key['token']}"})
        else:
            client = signed_in(app)
        asked.clear()
        answer = client.request(method, path.replace("{board}", board), json=body)
        assert hosts[kind] in asked, (method, path, answer.status_code, answer.text)
        assert answer.status_code != 500, (method, path)
    assert server.connections == 0

    # The form is saved with the URL it already had, and says what is wrong on a card.
    after = signed_in(
        create_app(Settings(**settings, tiko_private_network="deny"), resolver=inside)
    )
    assert save(after, urls["jira"], refresh_interval_s=60).is_success
    refused = after.post("/api/tasks/resolve", json={"ref": "DEV-2"}).json()["error"]
    assert refused["code"] == "jira_unavailable"
    assert "only to servers on the internet" in refused["message"]


CROOKED = [
    "https://xn--a.com",
    "https://ⓛocalhost",
    "https://a.com:443:80",
    "https://a.com:99999",
    "https://ann:pw@jira.example.com",
]


@pytest.mark.parametrize("url", CROOKED)
def test_a_url_no_request_could_use_is_not_saved(jira_client, url):
    saved = save(jira_client, url)
    assert saved.status_code == 422, saved.text
    assert saved.json()["error"]["code"] == "validation_failed"
    tested = jira_client.post("/api/settings/jira/test", json={"base_url": url, "token": TOKEN})
    assert tested.status_code == 422, tested.text


def test_a_caldav_address_that_does_not_parse_is_refused(client):
    account = {"address": "https://[bad", "username": "ann", "password": "made-up"}
    assert client.put("/api/me/caldav", json=account).status_code == 422


@pytest.mark.parametrize("url", CROOKED)
def test_a_url_saved_before_the_check_breaks_no_page(jira_client, url):
    jira_client.app.state.settings._check_address = lambda _: None
    jira = {"base_url": url, "token": TOKEN}
    saved = jira_client.put("/api/settings", json={"provider": "jira", "jira": jira})
    assert saved.is_success, saved.text
    assert jira_client.get("/api/settings").is_success
    assert jira_client.get("/api/me/tracker").is_success
    assert jira_client.post("/api/tasks/resolve", json={"ref": "DEV-1"}).status_code != 500


@pytest.mark.parametrize("url", CROOKED[:4])
@pytest.mark.parametrize("private", [True, False])
def test_a_caldav_address_no_request_could_use_is_refused(url, private):
    client = httpx.Client(transport=PublicTransport(resolver=lambda *_: [PUBLIC], inner=Internet()))
    http = CalDavHttp(client, private, lambda *_: [PUBLIC])
    account = CalDavAccount(f"{url}/", "ann", SecretStr("x"))
    with pytest.raises((CalDavAddressRefused, TrackerUnavailable)):
        CalDavReader(http, account).check()


def test_a_redirect_to_a_private_address_is_refused():
    def moved(request: httpx.Request) -> httpx.Response:
        return httpx.Response(301, headers={"location": "https://p1-cloud.example.com/"})

    class Moved(PublicTransport):
        def handle_request(self, request):
            if request.url.host == "cloud.example.com":
                return httpx.MockTransport(moved).handle_request(request)
            return super().handle_request(request)

    http = CalDavHttp(httpx.Client(transport=Moved(resolver=lambda *_: ["10.0.0.5"])), False)
    account = CalDavAccount(normalize_address("cloud.example.com"), "ann", SecretStr("x"))
    with pytest.raises(CalDavAddressRefused, match="p1-cloud"):
        CalDavReader(http, account).check()
