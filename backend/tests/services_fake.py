"""Google, Apple and GitHub as far as signing in goes, with real signatures."""

import base64
import json
import time
from urllib.parse import parse_qs, parse_qsl, urlsplit

import httpx
import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa

from app.domain.services import challenge

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
APPLE_KEY = ec.generate_private_key(ec.SECP256R1())
APPLE_P8 = base64.b64encode(
    APPLE_KEY.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
).decode()
ISSUER = {"google": "https://accounts.google.com", "apple": "https://appleid.apple.com"}


class FakeServices:
    def __init__(self) -> None:
        self.subject, self.email, self.verified = "s-1", "ada@example.com", True
        self.name: str | None = None
        # Changes what the signed token says or how it is signed.
        self.claims: dict = {}
        self.key, self.kid, self.alg = KEY, "k1", "RS256"
        self.fail: int | None = None
        self.exchanges = self.key_reads = 0
        self._asked: dict[str, dict] = {}

    def agree(self, url: str) -> tuple[str, str]:
        """The person says yes on the page at `url`: the code and state it sends back."""
        asked = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
        code = f"code-{len(self._asked)}"
        self._asked[code] = {**asked, "host": urlsplit(url).hostname}
        return code, asked["state"]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        host, path = request.url.host, request.url.path
        if self.fail:
            return httpx.Response(self.fail, json={"error": "the secret is secret-of-service"})
        if path.endswith(("/certs", "/auth/keys")):
            self.key_reads += 1
            key = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key()))
            return httpx.Response(200, json={"keys": [{**key, "kid": "k1", "alg": "RS256"}]})
        if host == "api.github.com":
            assert request.headers["authorization"] == "Bearer gh-access-token"
            if path == "/user":
                shown = {
                    "id": 42,
                    "email": "shown@example.com",
                    "login": "ada-l",
                    "name": self.name,
                }
                return httpx.Response(200, json=shown)
            mails = [
                {"email": "old@example.com", "primary": False, "verified": True},
                {"email": self.email, "primary": True, "verified": self.verified},
            ]
            return httpx.Response(200, json=mails)
        return self._exchange(dict(parse_qsl(request.content.decode())))

    def _exchange(self, form: dict) -> httpx.Response:
        self.exchanges += 1
        asked = self._asked.pop(form["code"], None)
        if asked is None or form["redirect_uri"] != asked["redirect_uri"]:
            return httpx.Response(400, json={"error": "invalid_grant"})
        if "code_challenge" in asked:
            assert challenge(form["code_verifier"]) == asked["code_challenge"]
        if asked["host"] == "github.com":
            return httpx.Response(200, json={"access_token": "gh-access-token"})
        name = "google" if "google" in asked["host"] else "apple"
        if name == "apple":
            said = jwt.decode(
                form["client_secret"],
                APPLE_KEY.public_key(),
                algorithms=["ES256"],
                audience=ISSUER["apple"],
            )
            assert said["iss"] == "TEAM" and said["sub"] == asked["client_id"]
        now = int(time.time())
        token = {
            "iss": ISSUER[name],
            "aud": asked["client_id"],
            "sub": self.subject,
            "iat": now,
            "exp": now + 600,
            "nonce": asked["nonce"],
            "email": self.email,
            "email_verified": str(self.verified).lower() if name == "apple" else self.verified,
            **({"name": self.name} if name == "google" and self.name else {}),
            **self.claims,
        }
        signed = jwt.encode(token, self.key, algorithm=self.alg, headers={"kid": self.kid})
        return httpx.Response(200, json={"id_token": signed})
