"""Signing in with a code sent by e-mail, and confirming it is you."""

import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.domain import sign_in as domain
from app.main import create_app
from tests.conftest import PASSWORD, add_account, all_rows, query_on, run_sql, signed_in

SITE = "http://testserver"
ADA = "ada@example.com"


class Box:
    """Keeps the letters instead of sending them."""

    def __init__(self) -> None:
        self.letters: list[tuple[str, str, str]] = []

    def send(self, to: str, subject: str, text: str) -> None:
        self.letters.append((to, subject, text))

    def close(self) -> None:
        pass

    def code(self) -> str:
        return re.match(r"\d{6}", self.letters[-1][1]).group()


def mail_settings(**more) -> Settings:
    given = {"tiko_url": SITE, "tiko_smtp_url": "log:", "tiko_mail_from": "tiko <t@example.com>"}
    return Settings(db_path=":memory:", **{**given, **more})


@pytest.fixture
def box() -> Box:
    return Box()


@pytest.fixture
def app(box):
    app = create_app(mail_settings(), mailer=box)
    run_sql(app, "UPDATE users SET email = ?, must_change_password = false", (ADA,))
    return app


@pytest.fixture
def clock(monkeypatch):
    """The wall clock of the routes, moved by hand."""
    now = time.time

    class Clock:
        ahead = 0.0

        def time(self) -> float:
            return now() + self.ahead

    clock = Clock()
    monkeypatch.setattr("app.api.sign_in.time", clock)
    return clock


def ask(client, email=ADA, **kw):
    return client.post("/api/auth/mail", json={"email": email}, **kw)


def enter(client, flow, code):
    return client.post("/api/auth/mail/code", json={"flow": flow, "code": code})


def other_than(code: str) -> str:
    return f"{(int(code) + 1) % 10**6:06}"


def error(response) -> str:
    return response.json()["error"]["code"]


def test_a_code_signs_in_and_works_once(app, box):
    client = TestClient(app)
    step = ask(client, " Ada@Example.com ").json()
    assert step["step"] == "code" and step["email"] == ADA
    assert box.letters[0][0] == ADA and "testserver" in box.letters[0][2]
    assert enter(client, step["flow"], box.code()).status_code == 204
    assert client.get("/api/auth/status").json()["me"]["username"] == "admin"
    assert error(enter(client, step["flow"], box.code())) == "sign_in_expired"


def test_a_code_works_only_in_the_browser_that_asked(app, box):
    flow = ask(TestClient(app)).json()["flow"]
    other = TestClient(app)
    assert error(enter(other, flow, box.code())) == "sign_in_expired"
    ask(other, "nobody@example.com")
    assert error(enter(other, flow, box.code())) == "sign_in_expired"


def test_an_address_without_an_account_gets_the_same_answer_and_no_letter(app, box):
    known, unknown = ask(TestClient(app)), ask(TestClient(app), "nobody@example.com")
    assert known.status_code == unknown.status_code == 200
    assert known.json().keys() == unknown.json().keys()
    assert known.json()["step"] == unknown.json()["step"]
    strip = re.compile(r"tiko_flow=[^;]+")
    assert strip.sub("", known.headers["set-cookie"]) == strip.sub(
        "", unknown.headers["set-cookie"]
    )
    assert [to for to, *_ in box.letters] == [ADA]


def test_the_answers_to_a_wrong_code_do_not_tell_who_has_an_account(app, box):
    answers = []
    for email in (ADA, "nobody@example.com"):
        client = TestClient(app)
        flow = ask(client, email).json()["flow"]
        # Even the right code of an address without an account is only a wrong one.
        code = other_than(box.code()) if email == ADA else "000000"
        answers.append(enter(client, flow, code).json())
    assert answers[0] == answers[1]


def test_the_right_code_for_nobody_is_a_wrong_code(app, box, monkeypatch):
    monkeypatch.setattr(domain.secrets, "randbelow", lambda _: 42)
    client = TestClient(app)
    flow = ask(client, "nobody@example.com").json()["flow"]
    assert error(enter(client, flow, "000042")) == "wrong_code"


def test_five_wrong_codes_burn_it(app, box):
    client = TestClient(app)
    flow = ask(client).json()["flow"]
    wrong = other_than(box.code())
    left = [enter(client, flow, wrong).json()["error"]["left"] for _ in range(5)]
    assert left == [4, 3, 2, 1, 0]
    assert error(enter(client, flow, box.code())) == "sign_in_expired"


def test_many_wrong_codes_at_once_still_get_five_tries(app, box, monkeypatch):
    client = TestClient(app)
    flow = ask(client).json()["flow"]
    wrong, compared = other_than(box.code()), []
    real = domain.hmac.compare_digest
    monkeypatch.setattr(
        domain.hmac, "compare_digest", lambda a, b: compared.append(1) or real(a, b)
    )
    # Past the limits that count over several codes, to see this one alone.
    service, holder = app.state.sign_in, client.cookies["tiko_flow"]
    for limiter in (service._wrong_for, service._wrong_from, service._wrong_server):
        limiter._limit = 1000

    def guess(_):
        try:
            service.enter(flow, wrong, holder, time.time(), "", None, None)
        except Exception as refused:
            return refused.code

    with ThreadPoolExecutor(20) as pool:
        codes = list(pool.map(guess, range(60)))
    assert len(compared) == 5
    assert codes.count("wrong_code") == 5 and codes.count("sign_in_expired") == 55


def test_a_code_dies_after_ten_minutes_and_a_new_one_replaces_it(app, box, clock):
    client = TestClient(app)
    flow = ask(client).json()["flow"]
    first = box.code()
    clock.ahead = domain.CODE_TTL_S + 1
    assert error(enter(client, flow, first)) == "sign_in_expired"
    assert client.post("/api/auth/mail/again", json={"flow": flow}).status_code == 204
    if box.code() != first:
        assert error(enter(client, flow, first)) == "wrong_code"
    assert enter(client, flow, box.code()).status_code == 204


def test_a_code_does_not_open_the_account_that_has_the_address_now(app, box):
    add_account(app, "bob", {})
    client = TestClient(app)
    flow, code = ask(client).json()["flow"], box.code()
    run_sql(app, "UPDATE users SET email = NULL")
    run_sql(app, "UPDATE users SET email = ? WHERE username = 'bob'", (ADA,))
    assert error(enter(client, flow, code)) == "wrong_code"
    # Nor does another one of the same wait go to them.
    sent = len(box.letters)
    assert client.post("/api/auth/mail/again", json={"flow": flow}).status_code == 204
    assert len(box.letters) == sent


def test_another_code_lasts_its_ten_minutes(app, box, clock):
    client = TestClient(app)
    flow = ask(client).json()["flow"]
    clock.ahead = domain.FLOW_TTL_S - 60
    again = client.post("/api/auth/mail/again", json={"flow": flow})
    assert "Max-Age=1800" in again.headers["set-cookie"]
    clock.ahead += domain.CODE_TTL_S - 5
    assert enter(client, flow, box.code()).status_code == 204


def test_letters_asked_for_at_once_stay_under_the_limit(box):
    app = create_app(mail_settings(tiko_mail_limit=3), mailer=box)
    run_sql(app, "UPDATE users SET email = ?", (ADA,))
    service = app.state.sign_in
    for limiter in service._sent_to:
        limiter._limit = 1000

    def start(n):
        try:
            return service.start(ADA, f"browser{n}", time.time(), "", None) and "asked"
        except Exception as refused:
            return refused.code

    with ThreadPoolExecutor(10) as pool:
        list(pool.map(start, range(20)))
    assert len(box.letters) == 3


def test_letters_to_one_address_are_limited_and_a_known_browser_is_not_held_up(app, box):
    mine = TestClient(app)
    step = ask(mine).json()
    assert enter(mine, step["flow"], box.code()).status_code == 204
    stranger = TestClient(app)
    for _ in range(4):
        assert ask(stranger).status_code == 200
    refused = ask(stranger)
    assert refused.status_code == 429 and int(refused.headers["retry-after"]) > 0
    # The same for an address nobody has.
    for _ in range(5):
        assert ask(stranger, "nobody@example.com").status_code == 200
    assert ask(stranger, "nobody@example.com").status_code == 429
    assert ask(mine).status_code == 200


def test_letters_from_one_network_address_are_limited(app):
    client = TestClient(app)
    codes = [ask(client, f"p{n}@example.com").status_code for n in range(21)]
    assert codes == [200] * 20 + [429]


def test_wrong_codes_from_one_network_address_are_limited(app, box):
    client, answers = TestClient(app), []
    for n in range(3):
        flow = ask(client, f"p{n}@example.com").json()["flow"]
        answers += [enter(client, flow, "000000").status_code for _ in range(4)]
    assert answers == [401] * 10 + [429] * 2


def test_the_day_of_the_server_ends_for_everyone_alike(box):
    app = create_app(mail_settings(tiko_mail_limit=2), mailer=box)
    run_sql(app, "UPDATE users SET email = ?", (ADA,))
    for _ in range(2):
        assert ask(TestClient(app)).status_code == 200
    assert ask(TestClient(app)).status_code == 429
    assert ask(TestClient(app), "nobody@example.com").status_code == 429


def test_a_disabled_account_is_told_only_after_the_code(app, box):
    run_sql(app, "UPDATE users SET disabled_at = now()")
    client = TestClient(app)
    flow = ask(client).json()["flow"]
    assert error(enter(client, flow, box.code())) == "account_disabled"
    assert client.get("/api/auth/status").json()["signed_in"] is False


@pytest.mark.parametrize(
    "email",
    ["", "ada", "ada@example", "a b@example.com", "a@b.com\nBcc: x@example.com", "a@b.c,d@e.com"],
)
def test_what_is_not_an_address_is_refused(app, box, email):
    assert ask(TestClient(app), email).status_code == 422
    assert ask(TestClient(app), "a" * 250 + "@example.com").status_code == 422
    assert box.letters == []


def test_without_a_mail_server_nothing_is_offered():
    app = create_app(Settings(db_path=":memory:"))
    client = signed_in(app)
    assert client.get("/api/auth/status").json()["ways"] == {
        "password": True,
        "mail": False,
        "services": [],
        "sign_up": "invite",
        "terms_url": "",
        "privacy_url": "",
        "url": "",
    }
    assert ask(client).status_code == 404
    assert client.put("/api/me/sign-in/email", json={"email": ADA}).status_code == 404
    assert client.get("/api/me/sign-in").json() == {
        "email": None,
        "has_password": True,
        "services": [],
    }


def test_at_another_address_of_the_server_mail_is_not_offered(app):
    client = TestClient(app, base_url="http://10.0.0.5")
    ways = client.get("/api/auth/status").json()["ways"]
    assert ways["mail"] is False and ways["url"] == SITE
    assert ask(client).status_code == 404


def test_on_https_the_cookie_is_kept_to_this_host(box):
    app = create_app(mail_settings(tiko_url="https://testserver"), mailer=box)
    run_sql(app, "UPDATE users SET email = ?", (ADA,))
    client = TestClient(app, base_url="https://testserver")
    cookie = ask(client).headers["set-cookie"]
    assert cookie.startswith("__Host-tiko_flow=") and "Secure" in cookie and "HttpOnly" in cookie


# Changing how you sign in.


@pytest.fixture
def me(app):
    run_sql(app, "UPDATE users SET email = NULL")
    return signed_in(app)


def put_email(client, email=ADA):
    return client.put("/api/me/sign-in/email", json={"email": email})


def test_an_address_is_added_after_its_code(me, box):
    flow = put_email(me).json()["flow"]
    assert me.get("/api/me/sign-in").json()["email"] is None
    assert enter(me, flow, box.code()).status_code == 204
    assert me.get("/api/me/sign-in").json()["email"] == ADA
    flow = put_email(me, "new@example.com").json()["flow"]
    assert enter(me, flow, box.code()).status_code == 204
    to, _, text = box.letters[-1]
    assert to == ADA and "no longer come here" in text and "new@example.com" not in text


def test_a_change_needs_a_recent_proof_by_password_or_code(app, me, box, clock):
    flow = put_email(me).json()["flow"]
    enter(me, flow, box.code())
    clock.ahead = domain.FRESH_S + 5
    assert error(put_email(me, "new@example.com")) == "confirm_sign_in"
    confirm = "/api/me/sign-in/confirm"
    assert error(me.post(confirm, json={"password": "nope"})) == "invalid_credentials"
    assert me.post(confirm, json={"password": PASSWORD}).status_code == 204
    assert put_email(me, "new@example.com").status_code == 200
    clock.ahead *= 3
    assert error(put_email(me, "new@example.com")) == "confirm_sign_in"
    flow = me.post(confirm, json={}).json()["flow"]
    assert box.letters[-1][0] == ADA and "confirm it is you" in box.letters[-1][2]
    assert enter(me, flow, box.code()).status_code == 204
    assert put_email(me, "new@example.com").status_code == 200


def test_a_change_belongs_to_the_session_that_asked(app, me, box):
    flow = put_email(me).json()["flow"]
    me.cookies.delete("tiko_session")
    assert error(enter(me, flow, box.code())) == "sign_in_expired"


def test_an_address_of_another_account_is_told_only_after_the_code(app, me, box):
    bob = add_account(app, "bob", {})
    flow = put_email(me).json()["flow"]
    enter(me, flow, box.code())
    taken = put_email(bob)
    assert taken.status_code == 200
    assert error(enter(bob, taken.json()["flow"], box.code())) == "email_taken"


def test_guesses_of_the_password_while_confirming_are_limited(me):
    answers = [
        me.post("/api/me/sign-in/confirm", json={"password": "nope"}).status_code for _ in range(11)
    ]
    assert answers == [401] * 10 + [429]


def test_codes_are_not_kept_or_logged(app, box, caplog):
    caplog.set_level(logging.DEBUG)
    client = TestClient(app)
    flow = ask(client).json()["flow"]
    code = box.code()
    assert code not in re.findall(r"(?<![\w.])\d{6}(?![\w.])", all_rows(app))
    enter(client, flow, other_than(code))
    enter(client, flow, code)
    formatter = logging.getLogger().handlers[0].formatter
    log = "\n".join(formatter.format(record) for record in caplog.records)
    assert ADA not in log and f" {code} " not in log and f'"{code}"' not in log


def test_expired_waits_are_purged(app):
    ask(TestClient(app))
    repo = app.state.sign_in._flows
    repo.purge("2000-01-01T00:00:00+00:00")
    db = app.state.boards._db
    assert query_on(db, "SELECT count(*) FROM sign_in_flows") == [(1,)]
    repo.purge("2999-01-01T00:00:00+00:00")
    assert query_on(db, "SELECT count(*) FROM sign_in_flows") == [(0,)]


# Settings that do not fit stop the start.


@pytest.mark.parametrize(
    ("given", "says"),
    [
        ({"tiko_url": ""}, "TIKO_URL"),
        ({"tiko_mail_from": ""}, "TIKO_MAIL_FROM"),
        ({"tiko_mail_from": "tiko"}, "TIKO_MAIL_FROM"),
        ({"tiko_url": "tiko.example.com"}, "TIKO_URL"),
        ({"tiko_url": "https://tiko.example.com/app"}, "without a path"),
        ({"tiko_url": "https://me@tiko.example.com"}, "TIKO_URL"),
        ({"tiko_smtp_url": "http://mail.example.com"}, "TIKO_SMTP_URL"),
        ({"tiko_smtp_url": "smtp://mail.example.com?tsl=off"}, "TIKO_SMTP_URL"),
        ({"tiko_smtp_url": "smtps://mail.example.com:port"}, "TIKO_SMTP_URL"),
    ],
)
def test_mail_settings_that_do_not_fit_stop_the_start(given, says):
    with pytest.raises(ValidationError, match=says):
        mail_settings(**given)


def test_the_address_and_the_mail_server_are_read():
    read = mail_settings(
        tiko_url="HTTPS://Tiko.Example.com:443/",
        tiko_smtp_url="smtps://u%40x:p%2Fw@mail.example.com",
    )
    assert read.tiko_url == "https://tiko.example.com"
    assert (read.smtp.host, read.smtp.port, read.smtp.tls) == ("mail.example.com", 465, "implicit")
    assert (read.smtp.user, read.smtp.password.get_secret_value()) == ("u@x", "p/w")
    assert mail_settings(tiko_smtp_url="smtp://mail.example.com").smtp[1:3] == (587, "starttls")
    assert mail_settings(tiko_smtp_url="smtp://localhost:25?tls=off").smtp[1:3] == (25, "off")
