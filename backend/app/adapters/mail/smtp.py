import logging
import smtplib
import ssl
import threading
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor, wait
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr
from functools import partial

from app.config import SmtpServer
from app.observability import MAIL

log = logging.getLogger(__name__)

TIMEOUT_S = 15.0
# Threads of their own: a mail server that hangs takes none from the requests.
THREADS = 2
# Letters waiting at once; more than this means the mail server is not keeping up.
WAITING = 100
# How long a stopping server waits for letters on their way.
CLOSE_S = 5.0


def _connect(server: SmtpServer) -> smtplib.SMTP:
    if server.tls == "implicit":
        return smtplib.SMTP_SSL(
            server.host, server.port, timeout=TIMEOUT_S, context=ssl.create_default_context()
        )
    client = smtplib.SMTP(server.host, server.port, timeout=TIMEOUT_S)
    if server.tls == "starttls":
        try:
            # Refuses a server that does not offer it, so the password never goes in the clear.
            client.starttls(context=ssl.create_default_context())
        except BaseException:
            client.close()
            raise
    return client


class SmtpMailer:
    """The `Mailer` port over SMTP. `send` only queues the letter; one that cannot be sent is
    told in the log, without its address, and in `tiko_mail_total`."""

    def __init__(
        self,
        server: SmtpServer,
        sender: str,
        connect: Callable[[SmtpServer], smtplib.SMTP] = _connect,
    ) -> None:
        self._server = server
        self._sender = sender
        self._connect = connect
        self._pool = ThreadPoolExecutor(THREADS, thread_name_prefix="mail")
        self._places = threading.BoundedSemaphore(WAITING)
        self._going: set[Future] = set()

    def send(self, to: str, subject: str, text: str) -> None:
        if not self._places.acquire(blocking=False):
            MAIL.labels("dropped").inc()
            log.error("a letter was dropped: %d are waiting for the mail server", WAITING)
            return
        letter = self._pool.submit(partial(self._send, to, subject, text))
        self._going.add(letter)
        letter.add_done_callback(self._going.discard)

    def _send(self, to: str, subject: str, text: str) -> None:
        try:
            letter = EmailMessage()
            letter["From"] = self._sender
            letter["To"] = to
            letter["Subject"] = subject
            letter["Date"] = formatdate()
            letter["Message-ID"] = make_msgid(domain=parseaddr(self._sender)[1].partition("@")[2])
            # Keeps "I am on vacation" answers away.
            letter["Auto-Submitted"] = "auto-generated"
            letter.set_content(text)
            with self._connect(self._server) as client:
                if self._server.user:
                    client.login(self._server.user, self._server.password.get_secret_value())
                client.send_message(letter)
        except Exception as error:
            MAIL.labels("failed").inc()
            # The text of the error may hold the address, so only its kind and code are kept.
            code = getattr(error, "smtp_code", "")
            log.error("a letter was not sent: %s %s", type(error).__name__, code)
        else:
            MAIL.labels("sent").inc()
        finally:
            self._places.release()

    def close(self) -> None:
        """Gives the letters on their way a moment, then drops the rest: a mail server that
        hangs must not hold up a restart."""
        _, left = wait(tuple(self._going), timeout=CLOSE_S)
        if left:
            log.error("%d letters were dropped: the server is stopping", len(left))
        self._pool.shutdown(wait=False, cancel_futures=True)


class LogMailer:
    """Prints letters to the log instead of sending them, for work on tiko itself."""

    def send(self, to: str, subject: str, text: str) -> None:
        log.warning("letter to %s: %s\n%s", to, subject, text)

    def close(self) -> None:
        pass
