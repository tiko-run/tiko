"""Letters over SMTP, against a server on this machine."""

import logging
import socketserver
import threading
import time

import pytest
from pydantic import SecretStr

from app.adapters.mail import smtp
from app.adapters.mail.smtp import SmtpMailer
from app.config import SmtpServer


class FakeSmtp(socketserver.ThreadingTCPServer):
    """Speaks just enough SMTP; `says` replaces the answer to a command."""

    daemon_threads = allow_reuse_address = True

    def __init__(self, says: dict[str, str] | None = None, hangs: bool = False) -> None:
        self.says, self.hangs = says or {}, hangs
        self.letters: list[str] = []
        self.commands: list[str] = []
        super().__init__(("127.0.0.1", 0), _Talk)
        threading.Thread(target=self.serve_forever, daemon=True).start()

    def at(self, tls: str = "off", user: str = "") -> SmtpServer:
        return SmtpServer("127.0.0.1", self.server_address[1], tls, user, SecretStr("pass-word"))


class _Talk(socketserver.StreamRequestHandler):
    def handle(self) -> None:
        server = self.server
        if server.hangs:
            time.sleep(5)
            return
        self._say("220 ready")
        while line := self.rfile.readline().decode().strip():
            word = line.split()[0].upper()
            server.commands.append(word)
            if word == "DATA":
                self._say("354 go on")
                lines = []
                while (text := self.rfile.readline().decode().rstrip("\r\n")) != ".":
                    lines.append(text)
                server.letters.append("\n".join(lines))
            self._say(server.says.get(word, "221 bye" if word == "QUIT" else "250 ok"))
            if word == "QUIT":
                return

    def _say(self, text: str) -> None:
        self.wfile.write(f"{text}\r\n".encode())


@pytest.fixture
def serve():
    servers = []

    def start(**kw) -> FakeSmtp:
        servers.append(FakeSmtp(**kw))
        return servers[-1]

    yield start
    for server in servers:
        server.shutdown()
        server.server_close()


def send(server: SmtpServer) -> None:
    mailer = SmtpMailer(server, "tiko <tiko@example.com>")
    mailer.send("ada@example.com", "123456 is your tiko code", "Hello, Ада.\n")
    mailer.close()


def test_a_letter_is_sent(serve):
    server = serve()
    send(server.at())
    [letter] = server.letters
    assert "To: ada@example.com" in letter and "From: tiko <tiko@example.com>" in letter
    assert "Subject: 123456 is your tiko code" in letter
    assert "@example.com>" in letter.split("Message-ID:")[1].splitlines()[0]
    assert "Auto-Submitted: auto-generated" in letter


def test_without_starttls_neither_the_password_nor_the_letter_leaves(serve, caplog):
    server = serve()
    send(server.at("starttls", user="me"))
    assert server.letters == [] and "AUTH" not in server.commands
    assert "a letter was not sent" in caplog.text


def test_a_refusal_is_logged_without_the_address(serve, caplog):
    caplog.set_level(logging.DEBUG)
    send(serve(says={"RCPT": "550 no ada@example.com here"}).at())
    assert "a letter was not sent: SMTPRecipientsRefused" in caplog.text
    assert "ada@example.com" not in caplog.text and "123456" not in caplog.text


def test_a_server_that_hangs_holds_up_nobody(serve, monkeypatch, caplog):
    monkeypatch.setattr(smtp, "TIMEOUT_S", 0.3)
    mailer = SmtpMailer(serve(hangs=True).at(), "tiko@example.com")
    began = time.monotonic()
    for _ in range(smtp.WAITING + 1):
        mailer.send("ada@example.com", "hi", "hi")
    assert time.monotonic() - began < 0.25
    assert "a letter was dropped" in caplog.text
    monkeypatch.setattr(smtp, "CLOSE_S", 0.1)
    began = time.monotonic()
    mailer.close()
    assert time.monotonic() - began < 0.25
    assert "letters were dropped: the server is stopping" in caplog.text
