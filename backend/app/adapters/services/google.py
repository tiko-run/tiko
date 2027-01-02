import httpx

from app.adapters.services.oidc import SigningKeys, asked, claims, email_of, with_query
from app.domain.services import Identity, challenge, said_name


class Google:
    name = "google"
    posts = False

    def __init__(self, client: httpx.Client, client_id: str, secret: str, back: str) -> None:
        self._client = client
        self._id = client_id
        self._secret = secret
        self._back = back
        self._keys = SigningKeys(client, "https://www.googleapis.com/oauth2/v3/certs")

    def address(self, state: str, nonce: str, verifier: str) -> str:
        return with_query(
            "https://accounts.google.com/o/oauth2/v2/auth",
            client_id=self._id,
            redirect_uri=self._back,
            response_type="code",
            scope="openid email profile",
            state=state,
            nonce=nonce,
            code_challenge=challenge(verifier),
            code_challenge_method="S256",
            # Many people have a work account and one of their own in the same browser.
            prompt="select_account",
        )

    def identity(self, code: str, nonce: str, verifier: str) -> Identity:
        body = asked(
            self._client,
            "POST",
            "https://oauth2.googleapis.com/token",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "client_id": self._id,
                "client_secret": self._secret,
                "redirect_uri": self._back,
                "code_verifier": verifier,
            },
        )
        issuers = ["https://accounts.google.com", "accounts.google.com"]
        said = claims(body.get("id_token"), self._keys, self._id, issuers, nonce)
        return Identity(said["sub"], *email_of(said), said_name(said.get("name")))
