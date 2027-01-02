"""Signing in with Google, Apple and GitHub."""

import logging
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.domain.services import TITLES
from app.main import create_app
from tests.conftest import PASSWORD, add_account, all_rows, query_on, run_sql, signed_in
from tests.services_fake import APPLE_P8, OTHER_KEY, FakeServices
from tests.test_sign_in import ADA, Box, enter, error, mail_settings, other_than

pytestmark = pytest.mark.not_a_tracker

SITE = "https://testserver"
NAMES = ["google", "apple", "github"]
SET = {
    "tiko_url": SITE,
    "tiko_google_client_id": "google-id",
    "tiko_google_client_secret": "secret-of-service",
    "tiko_github_client_id": "github-id",
    "tiko_github_client_secret": "secret-of-service",
    "tiko_apple_client_id": "apple-id",
    "tiko_apple_team_id": "TEAM",
    "tiko_apple_key_id": "KEY",
    "tiko_apple_key": APPLE_P8,
}


@pytest.fixture
def box() -> Box:
    return Box()


@pytest.fixture
def fake() -> FakeServices:
    return FakeServices()


@pytest.fixture
def app(box, fake):
    app = create_app(mail_settings(**SET), mailer=box, service_transport=httpx.MockTransport(fake))
    run_sql(app, "UPDATE users SET email = ?, must_change_password = false", (ADA,))
    return app


def browser(app) -> TestClient:
    return TestClient(app, base_url=SITE, follow_redirects=False)


def me(app, username="admin") -> TestClient:
    client = browser(app)
    body = {"username": username, "password": PASSWORD}
    assert client.post("/api/auth/login", json=body).status_code == 204
    return client


def leave(client, name, add=False) -> str:
    path = f"/api/me/sign-in/services/{name}" if add else f"/api/auth/services/{name}/start"
    response = client.post(path)
    assert response.status_code == 200, response.text
    return response.json()["url"]


def back(client, name, code, state) -> dict:
    """What the page is told after the service sent the browser back; {} when it is in."""
    path = f"/api/auth/services/{name}/return"
    if name == "apple":
        # A browser sends only SameSite=None cookies with a form posted from another site.
        other_site = TestClient(client.app, base_url=SITE, follow_redirects=False)
        if kept := client.cookies.get("__Host-tiko_posted"):
            other_site.cookies.set("__Host-tiko_posted", kept)
        response = other_site.post(path, data={"code": code, "state": state})
        if "sign_in_error" in response.headers["location"]:
            return told(response)
        response = client.get(response.headers["location"])
    else:
        response = client.get(path, params={"code": code, "state": state})
    return told(response)


def told(response) -> dict:
    assert response.status_code == 303, response.text
    where = urlsplit(response.headers["location"])
    assert (where.scheme, where.netloc, where.path) == ("", "", "/")
    return {k: v[0] for k, v in parse_qs(where.query).items()}


def go(client, fake, name, add=False) -> dict:
    return back(client, name, *fake.agree(leave(client, name, add)))


def username(client) -> str | None:
    who = client.get("/api/auth/status").json()["me"]
    return who and who["username"]


@pytest.mark.parametrize("name", NAMES)
def test_the_first_time_a_letter_shows_it_is_one_person_and_then_it_just_signs_in(
    app, box, fake, name
):
    client = browser(app)
    said = go(client, fake, name)
    step = client.get(f"/api/auth/flow/{said['flow']}").json()
    assert step == {"flow": said["flow"], "step": "code", "email": ADA, "service": name}
    assert username(client) is None and f"with {TITLES[name]}" in box.letters[0][2]
    assert enter(client, said["flow"], box.code()).status_code == 204
    assert username(client) == "admin"
    assert "was added to your tiko account" in box.letters[1][2]
    again = browser(app)
    assert go(again, fake, name) == {}
    assert username(again) == "admin" and len(box.letters) == 2


@pytest.mark.parametrize("name", NAMES)
def test_who_it_is_goes_by_the_id_and_not_the_address(app, box, fake, name):
    assert go(me(app), fake, name, add=True) == {"settings": "profile", "added": name}
    fake.email = "moved@example.com"
    client = browser(app)
    assert go(client, fake, name) == {} and username(client) == "admin"


@pytest.mark.parametrize("name", NAMES)
def test_someone_without_an_account_is_not_let_in(app, box, fake, name):
    fake.email = "nobody@example.com"
    client = browser(app)
    assert go(client, fake, name) == {"sign_in_error": "no_account", "service": name}
    assert username(client) is None and box.letters == []


@pytest.mark.parametrize("name", ["google", "apple"])
def test_an_address_the_service_did_not_check_does_not_tell_who_is_here(app, box, fake, name):
    fake.verified = False
    steps = []
    for email in (ADA, "nobody@example.com"):
        fake.email = email
        client = browser(app)
        step = client.get(f"/api/auth/flow/{go(client, fake, name)['flow']}").json()
        assert step["service"] is None
        steps.append(step.keys())
    assert steps[0] == steps[1]
    assert [to for to, *_ in box.letters] == [ADA]


def test_github_gives_only_the_address_it_checked(app, fake):
    fake.verified = False
    said = go(browser(app), fake, "github")
    assert said == {"sign_in_error": "no_email", "service": "github"}


# An answer that is not this browser's.


@pytest.mark.parametrize("name", NAMES)
def test_an_answer_for_another_browser_lets_nobody_in(app, fake, name):
    go(me(app), fake, name, add=True)
    attacker, victim = browser(app), browser(app)
    # The victim is sent the attacker's link, and says yes.
    code, state = fake.agree(leave(attacker, name))
    assert back(victim, name, code, state)["sign_in_error"] == "expired"
    # Also when the victim has a wait of their own open.
    leave(victim, name)
    assert back(victim, name, code, state)["sign_in_error"] == "expired"
    assert fake.exchanges == 1
    # Nothing of it was kept for the attacker to pick up.
    path = f"/api/auth/services/{name}/return"
    assert "sign_in_error" in told(attacker.get(path, params={"state": state}))
    assert username(attacker) is None and username(victim) is None


@pytest.mark.parametrize("name", NAMES)
def test_an_answer_works_once(app, fake, name):
    go(me(app), fake, name, add=True)
    client = browser(app)
    code, state = fake.agree(leave(client, name))
    assert back(client, name, code, state) == {}
    client.post("/api/auth/logout")
    assert back(client, name, code, state)["sign_in_error"] == "expired"
    assert username(client) is None


def test_an_answer_of_one_service_is_not_taken_by_another(app, fake):
    client = browser(app)
    code, state = fake.agree(leave(client, "google"))
    assert back(client, "github", code, state)["sign_in_error"] == "expired"


def test_only_apple_posts(app, fake):
    client = browser(app)
    code, state = fake.agree(leave(client, "google"))
    path = "/api/auth/services/google/return"
    assert client.post(path, data={"code": code, "state": state}).status_code == 404


@pytest.mark.parametrize(
    "change",
    [
        {"claims": {"nonce": "another"}},
        {"claims": {"aud": "another-app"}},
        {"claims": {"iss": "https://accounts.example.com"}},
        {"claims": {"exp": 1}},
        {"claims": {"sub": None}},
        {"key": OTHER_KEY},
        {"kid": "k9"},
        {"key": "x" * 32, "alg": "HS256"},
        {"fail": 500},
    ],
    ids=["nonce", "aud", "iss", "exp", "sub", "signature", "kid", "alg", "down"],
)
@pytest.mark.parametrize("name", ["google", "apple"])
def test_a_token_that_is_not_right_lets_nobody_in(app, fake, name, change, caplog):
    go(me(app), fake, name, add=True)
    client = browser(app)
    url = leave(client, name)
    for field, value in change.items():
        setattr(fake, field, value)
    assert back(client, name, *fake.agree(url))["sign_in_error"] == "unavailable"
    assert username(client) is None
    assert "secret-of-service" not in caplog.text


def test_unknown_keys_do_not_make_the_server_ask_for_keys_each_time(app, fake):
    fake.kid = "k9"
    for _ in range(3):
        go(browser(app), fake, "google")
    assert fake.key_reads == 1


@pytest.mark.parametrize("name", NAMES)
def test_cancel_at_the_service_says_so(app, fake, name):
    client = browser(app)
    _, state = fake.agree(leave(client, name))
    path, answer = f"/api/auth/services/{name}/return", {"error": "access_denied", "state": state}
    response = (
        client.post(path, data=answer) if name == "apple" else client.get(path, params=answer)
    )
    assert told(response)["sign_in_error"] == "cancelled"


# One more way to sign in.


def test_a_service_account_of_someone_else_is_not_added(app, fake):
    add_account(app, "bob", {})
    go(me(app), fake, "google", add=True)
    bob = me(app, "bob")
    assert go(bob, fake, "google", add=True)["sign_in_error"] == "taken"
    # Nor does the code to a shared mailbox take it from them.
    assert bob.get("/api/me/sign-in").json()["services"] == []


def test_adding_needs_a_recent_proof_and_the_session_that_asked(app, fake):
    client = me(app)
    code, state = fake.agree(leave(client, "google", add=True))
    session = client.cookies["tiko_session"]
    client.cookies.delete("tiko_session")
    assert back(client, "google", code, state)["sign_in_error"] == "expired"
    client.cookies.set("tiko_session", session, domain="testserver.local")
    run_sql(app, "UPDATE sessions SET proven_at = now() - interval '1 hour'")
    assert error(client.post("/api/me/sign-in/services/google")) == "confirm_sign_in"
    assert error(client.delete("/api/me/sign-in/services/google")) == "confirm_sign_in"
    assert browser(app).post("/api/me/sign-in/services/google").status_code == 401


def test_a_service_is_removed_and_signs_in_no_more(app, box, fake):
    client = me(app)
    go(client, fake, "google", add=True)
    [one] = client.get("/api/me/sign-in").json()["services"]
    assert one["name"] == "google" and one["email"] == ADA
    assert client.delete("/api/me/sign-in/services/google").status_code == 204
    assert "was removed from your tiko account" in box.letters[-1][2]
    assert client.delete("/api/me/sign-in/services/google").status_code == 404
    assert "flow" in go(browser(app), fake, "google")


def test_the_last_way_to_sign_in_stays(app, fake):
    client = me(app)
    go(client, fake, "google", add=True)
    fake.subject = "s-2"
    go(client, fake, "apple", add=True)
    run_sql(app, "UPDATE users SET password_hash = '!', email = NULL")
    user = query_on(app.state.boards._db, "SELECT id FROM users")[0][0]
    repo = app.state.sign_in._identities

    def remove(name):
        try:
            return repo.remove(user, name, True)
        except Exception as refused:
            return refused.code

    with ThreadPoolExecutor(2) as pool:
        said = list(pool.map(remove, ["google", "apple"]))
    assert sorted(map(str, said)) == ["True", "last_way"]
    assert len(client.get("/api/me/sign-in").json()["services"]) == 1


def test_a_disabled_account_is_not_let_in(app, fake):
    go(me(app), fake, "google", add=True)
    run_sql(app, "UPDATE users SET disabled_at = now()")
    assert go(browser(app), fake, "google")["sign_in_error"] == "disabled"


def test_a_wrong_code_after_a_service_adds_nothing(app, box, fake):
    client = browser(app)
    flow = go(client, fake, "google")["flow"]
    assert error(enter(client, flow, other_than(box.code()))) == "wrong_code"
    assert query_on(app.state.boards._db, "SELECT count(*) FROM user_identities") == [(0,)]


def test_coming_back_twice_sends_one_letter(app, box, fake):
    client = browser(app)
    code, state = fake.agree(leave(client, "google"))
    flow = back(client, "google", code, state)["flow"]
    path = "/api/auth/services/google/return"
    assert told(client.get(path, params={"code": code, "state": state}))["sign_in_error"]
    assert len(box.letters) == 1 and enter(client, flow, box.code()).status_code == 204


def test_a_service_that_hangs_takes_only_its_share_of_threads(app, fake):
    service = app.state.sign_in
    for _ in range(10):
        service._asking.acquire()
    assert go(browser(app), fake, "google")["sign_in_error"] == "unavailable"
    assert fake.exchanges == 0


@pytest.mark.parametrize("body", ["null", "[]", '"text"', "{}"])
@pytest.mark.parametrize("name", NAMES)
def test_an_answer_of_another_shape_is_a_failure_and_not_a_crash(box, name, body):
    answer = httpx.MockTransport(lambda _: httpx.Response(200, text=body))
    app = create_app(mail_settings(**SET), mailer=box, service_transport=answer)
    client = browser(app)
    state = parse_qs(urlsplit(leave(client, name)).query)["state"][0]
    assert back(client, name, "code", state)["sign_in_error"] == "unavailable"


def test_two_returns_at_once_send_one_letter(app, box, fake):
    client = browser(app)
    code, state = fake.agree(leave(client, "google"))
    service, signing = app.state.services["google"], app.state.sign_in
    holder = client.cookies["__Host-tiko_flow"]
    signing.hear(service, state, code, holder, time.time())
    with ThreadPoolExecutor(4) as pool:
        waits = pool.map(
            lambda _: signing.arrive(service, state, holder, time.time(), "", None, None), range(4)
        )
        assert {one.wait for one in waits} == {state}
    assert len(box.letters) == 1
    assert enter(client, state, box.code()).status_code == 204


def test_a_cookie_we_did_not_make_is_not_sent_back(app):
    client = browser(app)
    client.cookies.set("__Host-tiko_flow", "x")
    leave(client, "google")
    assert len(client.cookies.get("__Host-tiko_flow", domain="testserver.local")) == 43


def test_secrets_and_codes_are_not_kept_or_logged(app, box, fake, caplog):
    caplog.set_level(logging.DEBUG)
    client = browser(app)
    code, state = fake.agree(leave(client, "github"))
    back(client, "github", code, state)
    formatter = logging.getLogger().handlers[0].formatter
    own = [r for r in caplog.records if not r.name.startswith("httpx2")]
    log = "\n".join(formatter.format(record) for record in own)
    for secret in ("gh-access-token", "secret-of-service", ADA, f'"{code}"'):
        assert secret not in log
    assert "gh-access-token" not in all_rows(app)


def test_services_are_offered_only_where_people_can_come_back(app):
    assert browser(app).get("/api/auth/status").json()["ways"]["services"] == NAMES
    elsewhere = TestClient(app, base_url="http://10.0.0.5")
    assert elsewhere.get("/api/auth/status").json()["ways"]["services"] == []
    assert elsewhere.post("/api/auth/services/google/start").status_code == 404
    assert browser(app).post("/api/auth/services/nope/start").status_code == 404


def test_a_server_without_services_has_no_such_routes(box):
    client = signed_in(create_app(mail_settings(), mailer=box))
    assert client.post("/api/auth/services/google/start").status_code == 404
    assert client.get("/api/auth/services/google/return").status_code == 404


@pytest.mark.parametrize(
    ("given", "says"),
    [
        ({"tiko_google_client_secret": None}, "TIKO_GOOGLE_CLIENT_SECRET"),
        ({"tiko_apple_key_id": ""}, "TIKO_APPLE_KEY_ID"),
        ({"tiko_apple_key": "nope"}, "TIKO_APPLE_KEY"),
        ({"tiko_smtp_url": None}, "TIKO_SMTP_URL"),
        ({"tiko_url": "http://testserver"}, "https"),
    ],
)
def test_half_of_a_service_stops_the_start(given, says):
    with pytest.raises(ValidationError, match=says) as stopped:
        mail_settings(**{**SET, **given})
    assert "secret-of-service" not in str(stopped.value)
