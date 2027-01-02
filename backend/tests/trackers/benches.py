import pytest

from tests.trackers.bench import Bench
from tests.trackers.caldav import CalDavBench
from tests.trackers.demo import DemoBench
from tests.trackers.github import GitHubBench
from tests.trackers.jira import JiraCloudBench, JiraDcBench
from tests.trackers.linear import LinearBench
from tests.trackers.own import OwnBench
from tests.trackers.todoist import TodoistBench

# Every tracker in `SOURCES` needs one; Jira has two, which share a sheet.
BENCHES: dict[str, type[Bench]] = {
    b.id: b
    for b in (
        JiraDcBench,
        JiraCloudBench,
        GitHubBench,
        LinearBench,
        CalDavBench,
        TodoistBench,
        DemoBench,
        OwnBench,
    )
}

# Scenarios that cannot exist for a tracker, and why.
NO_CREDENTIAL = {
    "demo": "the demo tasks are open to everyone and need no credential",
    "tiko": "its own tasks belong to everyone in the workspace and need no credential",
}
NO_REQUESTS = {
    "demo": "the demo tasks are made up in the app: there is nothing to fail",
    "tiko": "its own tasks are read from its own database",
}


def on_benches(exempt: dict[str, str] | None = None):
    """Runs a scenario on every bench but the exempt ones, which show as skipped."""
    reasons = exempt or {}
    params = [
        pytest.param(b, marks=pytest.mark.skip(reason=reasons[b])) if b in reasons else b
        for b in BENCHES
    ]
    return pytest.mark.parametrize("bench", params, indirect=True)
