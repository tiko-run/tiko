import time

import httpx
import jwt

from app.adapters.services.oidc import SigningKeys, asked, claims, email_of, with_query
from app.domain.services import Identity

ISSUER = "https://appleid.apple.com"
SECRET_TTL_S = 300


class Apple:
    name = "apple"
    # Apple sends the e-mail only this way.
    posts = True

    def __init__(
        self, client: httpx.Client, client_id: str, team: str, key_id: str, key: str, back: str
    ) -> None:
        self._client = client
        self._id = client_id
        self._team = team
        self._key_id = key_id
        self._key = key
        self._back = back
        self._keys = SigningKeys(client, f"{ISSUER}/auth/keys")

    def _secret(self) -> str:
        """Apple takes a token signed with our key instead of a secret; made anew each time, so
        none runs out after six months."""
        now = int(time.time())
        said = {
            "iss": self._team,
            "sub": self._id,
            "aud": ISSUER,
            "iat": now,
            "exp": now + SECRET_TTL_S,
        }
        return jwt.encode(said, self._key, algorithm="ES256", headers={"kid": self._key_id})

    def address(self, state: str, nonce: str, verifier: str) -> str:
        return with_query(
            f"{ISSUER}/auth/authorize",
            client_id=self._id,
            redirect_uri=self._back,
            response_type="code",
            response_mode="form_post",
            scope="name email",
            state=state,
            nonce=nonce,
        )

    def identity(self, code: str, nonce: str, verifier: str) -> Identity:
        body = asked(
            self._client,
            "POST",
            f"{ISSUER}/auth/token",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "client_id": self._id,
                "client_secret": self._secret(),
                "redirect_uri": self._back,
            },
        )
        said = claims(body.get("id_token"), self._keys, self._id, [ISSUER], nonce)
        return Identity(said["sub"], *email_of(said))
