import logging

import pytest

from tests.trackers.benches import BENCHES


@pytest.fixture
def bench(request):
    """The bench a scenario runs on. After every scenario: only read calls were made, only to
    the tracker, and no credential is in an answer or a log line."""
    made = BENCHES[request.param]()
    yield made
    logging.getLogger().removeHandler(made.log)
    made.check_requests()
    made.check_leaks()
