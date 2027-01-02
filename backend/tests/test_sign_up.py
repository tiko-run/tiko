"""Accounts of people who come for the first time, and a server without passwords."""

import json
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from pydantic import ValidationError

from app.adapters.storage import postgres
from app.domain.newcomers import own_workspace
from app.main import create_app
from tests.conftest import PASSWORD, all_rows, query_on, run_sql
from tests.extensions.limits import Limits
from tests.services_fake import FakeServices
from tests.test_sign_in import ADA, Box, enter, error, mail_settings
from tests.test_sign_in_services import NAMES, SET, back, browser, go, leave, told

pytestmark = pytest.mark.not_a_tracker

NEW = "new@example.com"
OPEN = {
    **SET,
    "tiko_smtp_url": "smtps://mail.example.com",
    "tiko_sign_up": "open",
    "tiko_terms_url": "https://example.com/terms",
    "tiko_privacy_url": "https://example.com/privacy",
    "tiko_private_network": "deny",
}


@pytest.fixture
def box() -> Box:
    return Box()


@pytest.fixture
def fake() -> FakeServices:
    fake = FakeServices()
    fake.email, fake.name = NEW, "Mira Olsen"
    return fake


@pytest.fixture
def limits() -> Limits:
    return Limits(1)


def make(box, fake, extensions=(), **given):
    app = create_app(
        mail_settings(**{**SET, **given}),
        mailer=box,
        service_transport=httpx.MockTransport(fake),
        extensions=extensions,
    )
    run_sql(app, "UPDATE users SET email = ?, must_change_password = false", (ADA,))
    return app


@pytest.fixture
def opened(box, fake, limits):
    return make(box, fake, [limits.found()], **OPEN)


@pytest.fixture
def closed(box, fake):
    return make(box, fake)


def me(client) -> dict:
    return client.get("/api/auth/status").json()["me"]


def admin_of(app):
    client = browser(app)
    body = {"username": "admin", "password": PASSWORD}
    assert client.post("/api/auth/login", json=body).status_code == 204
    return client


def invite(app, role="member") -> str:
    made = admin_of(app).post(f"/api/w/{default(app)}/invites", json={"role": role})
    return made.json()["url"].partition("=")[2]


def default(app) -> str:
    return app.state.boards._db.default_workspace


def by_mail(client, box, email=NEW, **more) -> dict:
    """Up to the right code; what comes next."""
    flow = client.post("/api/auth/mail", json={"email": email, **more}).json()["flow"]
    answer = enter(client, flow, box.code())
    return answer.json() if answer.content else {}


def give(client, flow, name="Mira Olsen"):
    return client.post(f"/api/auth/flow/{flow}/name", json={"name": name})


def people(app) -> int:
    return query_on(app.state.boards._db, "SELECT count(*) FROM users")[0][0]


# Anyone may come.


def test_by_mail_a_newcomer_gives_a_name_and_gets_a_workspace(opened, box, limits):
    client = browser(opened)
    step = by_mail(client, box)
    assert step == {"flow": step["flow"], "step": "name", "email": NEW, "service": None}
    assert me(client) is None and people(opened) == 1
    # A reload comes back to the same step, and the code is over.
    assert client.get(f"/api/auth/flow/{step['flow']}").json() == step
    assert error(enter(client, step["flow"], box.code())) == "sign_in_expired"
    assert give(client, step["flow"], "  ").status_code == 422
    assert give(client, step["flow"]).status_code == 204
    who = me(client)
    assert who["name"] == "Mira Olsen" and who["server_admin"] is False
    [place] = who["workspaces"]
    assert (place["name"], place["role"], place["owner"]) == (
        "Mira Olsen's workspace",
        "admin",
        True,
    )
    assert [event.action for event in limits.events] == ["created"]
    assert client.get("/api/me/sign-in").json() == {
        "email": NEW,
        "has_password": False,
        "services": [],
    }
    # Next time the same address just signs in.
    again = browser(opened)
    assert by_mail(again, box) == {} and me(again)["id"] == who["id"]


@pytest.mark.parametrize("name", ["google", "github"])
def test_with_a_service_a_newcomer_is_in_at_once(opened, box, fake, name):
    client = browser(opened)
    assert go(client, fake, name) == {}
    who = me(client)
    assert who["name"] == "Mira Olsen" and len(who["workspaces"]) == 1 and box.letters == []
    assert client.get("/api/me/sign-in").json()["services"][0]["name"] == name
    again = browser(opened)
    assert go(again, fake, name) == {} and me(again)["id"] == who["id"]


@pytest.mark.parametrize(
    ("user", "named"),
    [
        (json.dumps({"name": {"firstName": "Mira", "lastName": "Olsen"}}), "Mira Olsen"),
        (None, None),
        ("not json", None),
        ('{"name": 7}', None),
        ('{"name": {"firstName": ""}}', None),
    ],
)
def test_apple_gives_the_name_beside_the_code_or_it_is_asked(opened, fake, user, named):
    client = browser(opened)
    code, state = fake.agree(leave(client, "apple"))
    form = {"code": code, "state": state} | ({"user": user} if user else {})
    path = "/api/auth/services/apple/return"
    posted = client.post(path, data=form)
    said = told(client.get(posted.headers["location"]))
    if named:
        assert said == {} and me(client)["name"] == named
    else:
        assert client.get(f"/api/auth/flow/{said['flow']}").json()["step"] == "name"
        assert give(client, said["flow"], "Mira").status_code == 204
        # Apple signs them in from now on.
        assert go(browser(opened), fake, "apple") == {}


def test_a_github_account_without_a_name_goes_by_its_login(opened, fake):
    fake.name = None
    client = browser(opened)
    assert go(client, fake, "github") == {} and me(client)["name"] == "ada-l"


def test_an_address_a_service_did_not_check_takes_a_code_first(opened, box, fake):
    fake.verified = False
    client = browser(opened)
    flow = go(client, fake, "google")["flow"]
    assert me(client) is None
    assert enter(client, flow, box.code()).status_code == 204
    assert me(client)["name"] == "Mira Olsen"


def test_the_address_of_someone_else_does_not_make_a_second_account(opened, box, fake):
    fake.email = ADA
    client = browser(opened)
    assert "flow" in go(client, fake, "google") and me(client) is None and people(opened) == 1


def test_many_requests_at_once_make_one_account(opened, box):
    client = browser(opened)
    flow = by_mail(client, box)["flow"]
    service, holder = opened.state.sign_in, client.cookies["__Host-tiko_flow"]

    def name(_):
        try:
            return bool(service.name(flow, "Mira", holder, time.time(), "").session)
        except Exception as refused:
            return refused.code

    with ThreadPoolExecutor(10) as pool:
        said = list(pool.map(name, range(20)))
    assert said.count(True) == 1 and said.count("sign_in_expired") == 19
    assert people(opened) == 2


def test_two_waits_with_one_address_make_one_account(opened, box):
    first, second = browser(opened), browser(opened)
    flows = [by_mail(one, box)["flow"] for one in (first, second)]
    assert give(first, flows[0]).status_code == 204
    assert error(give(second, flows[1])) == "sign_in_expired"
    assert people(opened) == 2
    rows = query_on(opened.state.boards._db, "SELECT count(*) FROM workspaces")
    assert rows == [(2,)]


def test_a_newcomer_past_the_limit_or_a_broken_rule_is_in_without_a_workspace(opened, fake, limits):
    limits.limit = 0
    client = browser(opened)
    assert go(client, fake, "google") == {}
    assert me(client)["workspaces"] == [] and me(client)["can_create_workspace"] is True


def test_accounts_from_one_network_address_are_limited(opened, fake):
    for n in range(10):
        fake.subject, fake.email = f"s{n}", f"p{n}@example.com"
        assert go(browser(opened), fake, "google") == {}
    fake.subject, fake.email = "s10", "p10@example.com"
    assert go(browser(opened), fake, "google")["sign_in_error"] == "too_many"
    assert people(opened) == 11


def test_sign_ups_cannot_use_up_the_letters_of_people_who_are_here(box, fake, limits):
    app = make(box, fake, [limits.found()], **OPEN, tiko_mail_limit=5)
    for n in range(6):
        body = {"email": f"p{n}@example.com"}
        assert browser(app).post("/api/auth/mail", json=body).status_code == 200
    assert len(box.letters) == 4
    assert browser(app).post("/api/auth/mail", json={"email": ADA}).status_code == 200
    assert box.letters[-1][0] == ADA


def test_one_letter_a_day_is_kept_for_someone_who_is_here(box, fake, limits):
    app = make(box, fake, [limits.found()], **OPEN, tiko_mail_limit=1)
    for email in (NEW, ADA):
        assert browser(app).post("/api/auth/mail", json={"email": email}).status_code == 200
    assert [to for to, *_ in box.letters] == [ADA]


def test_a_long_name_still_makes_a_workspace_name():
    assert own_workspace("x" * 64) == "x" * 52 + "'s workspace"


# Only who was invited.


def test_without_an_invite_nobody_new_comes_in(closed, box, fake):
    client = browser(closed)
    client.post("/api/auth/mail", json={"email": NEW})
    client.post("/api/auth/mail", json={"email": NEW, "invite": "made-up"})
    assert box.letters == []
    assert go(client, fake, "google")["sign_in_error"] == "no_account"
    assert people(closed) == 1


def test_an_invite_lets_in_by_mail_to_its_workspace_with_its_role(closed, box):
    client = browser(closed)
    token = invite(closed, "admin")
    step = by_mail(client, box, invite=token)
    assert step["step"] == "name" and give(client, step["flow"]).status_code == 204
    [place] = me(client)["workspaces"]
    assert (place["id"], place["role"], place["owner"]) == (default(closed), "admin", False)
    assert browser(closed).get(f"/api/invites/{token}").status_code == 410


@pytest.mark.parametrize("name", NAMES)
def test_an_invite_lets_in_with_a_service(closed, fake, name):
    client = browser(closed)
    token = invite(closed)
    url = client.post(f"/api/auth/services/{name}/start", json={"invite": token}).json()["url"]
    said = back(client, name, *fake.agree(url))
    if name == "apple":
        assert give(client, said["flow"]).status_code == 204
    assert [place["id"] for place in me(client)["workspaces"]] == [default(closed)]


def test_two_people_with_one_invite_make_one_account(closed, box):
    token = invite(closed)
    first, second = browser(closed), browser(closed)
    flows = [
        by_mail(client, box, email, invite=token)["flow"]
        for client, email in ((first, NEW), (second, "other@example.com"))
    ]
    assert give(first, flows[0]).status_code == 204
    assert error(give(second, flows[1])) == "invite_expired"
    assert people(closed) == 2 and me(second) is None


def test_a_password_reset_link_is_not_an_invite(closed, box):
    boss = admin_of(closed)
    reset = boss.post(f"/api/accounts/{me(boss)['id']}/reset").json()["url"].partition("=")[2]
    browser(closed).post("/api/auth/mail", json={"email": NEW, "invite": reset})
    assert box.letters == []


def test_an_invite_taken_back_after_the_code_lets_nobody_in(closed, box):
    token = invite(closed)
    client = browser(closed)
    flow = by_mail(client, box, invite=token)["flow"]
    run_sql(closed, "UPDATE invites SET revoked_at = now()")
    assert error(give(client, flow)) == "invite_expired" and people(closed) == 1


def test_the_invite_itself_is_not_kept(closed, box):
    token = invite(closed)
    browser(closed).post("/api/auth/mail", json={"email": NEW, "invite": token})
    assert token not in all_rows(closed)


# Without passwords.


def no_passwords(box, fake, **more):
    given = {"tiko_smtp_url": "smtps://mail.example.com", "tiko_passwords": "off"}
    return create_app(
        mail_settings(**{**SET, **given, "tiko_admin_email": "Boss@Example.com", **more}),
        mailer=box,
        service_transport=httpx.MockTransport(fake),
    )


def test_the_first_admin_signs_in_with_a_code(box, fake):
    app = no_passwords(box, fake)
    client = browser(app)
    assert client.get("/api/auth/status").json()["ways"]["password"] is False
    assert by_mail(client, box, "boss@example.com") == {}
    who = me(client)
    assert who["username"] == "admin" and who["server_admin"] is True
    assert who["must_change_password"] is False
    for method, path, body in (
        ("POST", "/api/auth/login", {"username": "admin", "password": "!"}),
        ("PUT", "/api/me/password", {"current": "!", "new": "a-long-password"}),
        ("POST", f"/api/accounts/{who['id']}/reset", None),
        ("POST", "/api/invites/x/accept", {"password": "a-long-password"}),
    ):
        assert client.request(method, path, json=body).status_code == 404, path


def test_someone_without_a_password_makes_an_api_key_after_a_recent_sign_in(opened, fake):
    client = browser(opened)
    go(client, fake, "google")
    here = me(client)["workspaces"][0]["id"]
    client.put(f"/api/w/{here}/settings", json={"api_keys": True})
    path, body = f"/api/w/{here}/me/api-keys", {"name": "agent"}
    made = client.post(path, json=body)
    assert made.status_code == 201, made.text
    run_sql(opened, "UPDATE sessions SET proven_at = now() - interval '1 hour'")
    assert error(client.post(path, json=body)) == "confirm_sign_in"
    # Someone who has a password still gives it.
    boss = admin_of(opened)
    boss.put(f"/api/w/{default(opened)}/settings", json={"api_keys": True})
    refused = boss.post(f"/api/w/{default(opened)}/me/api-keys", json=body)
    assert error(refused) == "invalid_credentials"


def test_a_password_of_before_is_not_asked_for_once_they_are_off(box, fake):
    make(box, fake)
    app = no_passwords(box, fake)
    client = browser(app)
    assert by_mail(client, box, ADA) == {}
    assert client.get("/api/me/sign-in").json()["has_password"] is False
    client.put(f"/api/w/{default(app)}/settings", json={"api_keys": True})
    made = client.post(f"/api/w/{default(app)}/me/api-keys", json={"name": "agent"})
    assert made.status_code == 201, made.text


def test_people_shows_addresses_to_admins(closed, box):
    boss = admin_of(closed)
    [person] = boss.get(f"/api/w/{default(closed)}/people").json()["people"]
    assert person["email"] == ADA
    token = invite(closed)
    client = browser(closed)
    give(client, by_mail(client, box, invite=token)["flow"])
    found = client.get(f"/api/w/{default(closed)}/people/directory").json()["people"]
    assert all("email" not in one for one in found)


def test_a_tracker_is_tested_ten_times_a_minute(closed):
    boss = admin_of(closed)
    path = f"/api/w/{default(closed)}/settings/jira/test"
    codes = [boss.post(path, json={}).status_code for _ in range(11)]
    assert 429 not in codes[:10] and codes[10] == 429


# Refused starts.


@pytest.mark.parametrize(
    ("given", "says"),
    [
        ({"tiko_url": "http://testserver", "tiko_apple_client_id": ""}, "http"),
        ({"tiko_terms_url": ""}, "TIKO_TERMS_URL"),
        ({"tiko_privacy_url": ""}, "TIKO_PRIVACY_URL"),
        ({"tiko_privacy_url": "javascript:x"}, "TIKO_PRIVACY_URL"),
        ({"tiko_private_network": None}, "TIKO_PRIVATE_NETWORK"),
        ({"tiko_caldav_private_network": "allow"}, "TIKO_CALDAV_PRIVATE_NETWORK"),
        ({"tiko_smtp_url": "log:"}, "TIKO_SMTP_URL"),
        ({"tiko_demo": True}, "TIKO_DEMO"),
    ],
)
def test_open_sign_up_does_not_start_half_set(given, says):
    with pytest.raises(ValidationError, match=says):
        mail_settings(**{**OPEN, **given})


def test_open_sign_up_needs_somebody_to_allow_workspaces(box, fake, capsys):
    with pytest.raises(SystemExit):
        make(box, fake, **OPEN)
    assert "lets people create workspaces" in capsys.readouterr().err


def test_a_server_nobody_could_sign_in_to_does_not_start(box, fake, capsys):
    with pytest.raises(SystemExit):
        no_passwords(box, fake, tiko_admin_email="")
    assert "TIKO_ADMIN_EMAIL" in capsys.readouterr().err
    make(box, fake)
    db = postgres.shared(mail_settings().database_url)
    with db.transaction(None) as conn:
        conn.execute("UPDATE users SET email = NULL")
    with pytest.raises(SystemExit):
        no_passwords(box, fake)
    assert "no server admin has an e-mail address" in capsys.readouterr().err
    with pytest.raises(ValidationError, match="TIKO_SMTP_URL"):
        mail_settings(tiko_passwords="off")
    smtp = "smtps://mail.example.com"
    with pytest.raises(ValidationError, match="TIKO_DEMO"):
        mail_settings(tiko_passwords="off", tiko_smtp_url=smtp, tiko_demo=True)
