import httpx

from app.adapters.services.oidc import asked, with_query
from app.domain.errors import ServiceFailed
from app.domain.services import Identity, challenge, said_name

API = "https://api.github.com"


class GitHub:
    """Has no signed token: the person is who the API says the access token belongs to. The token
    is dropped right after."""

    name = "github"
    posts = False

    def __init__(self, client: httpx.Client, client_id: str, secret: str, back: str) -> None:
        self._client = client
        self._id = client_id
        self._secret = secret
        self._back = back

    def address(self, state: str, nonce: str, verifier: str) -> str:
        return with_query(
            "https://github.com/login/oauth/authorize",
            client_id=self._id,
            redirect_uri=self._back,
            scope="user:email",
            state=state,
            code_challenge=challenge(verifier),
            code_challenge_method="S256",
        )

    def identity(self, code: str, nonce: str, verifier: str) -> Identity:
        body = asked(
            self._client,
            "POST",
            "https://github.com/login/oauth/access_token",
            headers={"accept": "application/json"},
            data={
                "code": code,
                "client_id": self._id,
                "client_secret": self._secret,
                "redirect_uri": self._back,
                "code_verifier": verifier,
            },
        )
        token = body.get("access_token")
        if not isinstance(token, str) or not token:
            raise ServiceFailed("GitHub gave no access token")
        headers = {
            "accept": "application/vnd.github+json",
            "authorization": f"Bearer {token}",
            "x-github-api-version": "2022-11-28",
        }
        person = asked(self._client, "GET", f"{API}/user", headers=headers)
        # The main one may be anywhere in the list; a hundred is the most of a page.
        emails = asked(
            self._client, "GET", f"{API}/user/emails?per_page=100", list, headers=headers
        )
        if not isinstance(person.get("id"), int):
            raise ServiceFailed("GitHub did not say who came")
        # The one letters to the person go to, and only if GitHub checked it.
        main = (e for e in emails if isinstance(e, dict) and e.get("primary") and e.get("verified"))
        email = next((e.get("email") for e in main), None)
        name = said_name(person.get("name")) or said_name(person.get("login"))
        return Identity(str(person["id"]), email, email is not None, name)
