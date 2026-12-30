import logging

import pytest

from tests.trackers.benches import BENCHES


@pytest.fixture
def bench(request, caplog):
    """The bench a scenario runs on. After every scenario: only read calls were made, only to
    the tracker, and no credential is in an answer or a log line."""
    caplog.set_level(logging.DEBUG)
    made = BENCHES[request.param]()
    yield made
    made.check_requests()
    made.check_leaks(caplog.get_records("setup") + caplog.get_records("call"))
