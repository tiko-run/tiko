"""Related tasks (spec 059): what trackers return one level away, grouped by tiko."""

import json

import httpx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.adapters.tasks.jira_cloud import JiraCloudProvider
from app.adapters.tasks.jira_dc import JiraDcProvider
from app.domain.relations import MAX_CALL, MAX_GROUP, Related, group
from app.domain.settings import JiraCredentials
from app.domain.tasks import Task
from tests.jira_cloud_fake import EMAIL, FakeJiraCloud
from tests.jira_fake import TOKEN, FakeJira, issue

# Found by their type, whatever a site calls them.
EPIC_LINK = {
    "id": "customfield_10014",
    "name": "Ссылка на эпик",
    "custom": True,
    "schema": {"type": "any", "custom": "com.pyxis.greenhopper.jira:gh-epic-link"},
}
PARENT_LINK = {
    "id": "customfield_10018",
    "name": "Parent Link",
    "custom": True,
    "schema": {"type": "any", "custom": "com.atlassian.jpo:jpo-custom-field-parent"},
}


def typed(key: str, type_name: str, subtask: bool = False, **fields) -> dict:
    found = issue(key)
    found["fields"]["issuetype"] = {"name": type_name, "subtask": subtask}
    found["fields"].update(fields)
    return found


def site() -> dict[str, dict]:
    return {
        "PLAN-1": typed("PLAN-1", "Initiative"),
        "PLAN-2": typed("PLAN-2", "Epic", customfield_10018={"data": {"key": "PLAN-1"}}),
        "PLAN-3": typed("PLAN-3", "Story", customfield_10014="PLAN-2"),
        "PLAN-4": typed("PLAN-4", "Story", customfield_10014="PLAN-2"),
        "PLAN-5": typed("PLAN-5", "Sub-task", True, parent={"key": "PLAN-3"}),
        "PLAN-6": typed("PLAN-6", "Story"),
    }


def dc(fake: FakeJira) -> JiraDcProvider:
    creds = JiraCredentials(base_url="https://jira.example.com", token=SecretStr(TOKEN))
    return JiraDcProvider(lambda: creds, httpx.Client(transport=httpx.MockTransport(fake)))


def shape(related: list[Related]) -> set[tuple[str, str, str]]:
    return {(r.of, r.group, r.task.key) for r in related}


def test_data_center_finds_children_through_epic_link_parent_link_and_parent():
    fake = FakeJira(site())
    fake.fields = [EPIC_LINK, PARENT_LINK]
    related = dc(fake).related(["PLAN-1", "PLAN-2", "PLAN-3"], links=False)
    assert shape(related) == {
        ("PLAN-1", "children", "PLAN-2"),
        ("PLAN-2", "children", "PLAN-3"),
        ("PLAN-2", "children", "PLAN-4"),
        ("PLAN-3", "subtasks", "PLAN-5"),
    }
    # One search per mechanism, all keys at once.
    searches = [r for r in fake.requests if r.url.path.endswith("/search")]
    assert len(searches) == 3


def test_a_site_without_epic_link_asks_parent_only():
    fake = FakeJira(site())
    assert shape(dc(fake).related(["PLAN-2", "PLAN-3"], links=False)) == {
        ("PLAN-3", "subtasks", "PLAN-5")
    }


def test_keys_that_are_not_keys_never_reach_the_query():
    fake = FakeJira(site())
    assert dc(fake).related(['PLAN-1) OR (project = "X"'], links=False) == []
    assert not [r for r in fake.requests if r.url.path.endswith("/search")]


def test_cloud_reads_every_level_from_parent():
    issues = site()
    issues["PLAN-2"]["fields"]["parent"] = {"key": "PLAN-1"}
    issues["PLAN-3"]["fields"]["parent"] = {"key": "PLAN-2"}
    fake = FakeJiraCloud(issues)
    fake.fields = [EPIC_LINK]
    creds = JiraCredentials(
        base_url="https://example.atlassian.net", token=SecretStr(TOKEN), email=EMAIL, kind="cloud"
    )
    cloud = JiraCloudProvider(lambda: creds, httpx.Client(transport=httpx.MockTransport(fake)))
    assert shape(cloud.related(["PLAN-1", "PLAN-2", "PLAN-3"], links=False)) == {
        ("PLAN-1", "children", "PLAN-2"),
        ("PLAN-2", "children", "PLAN-3"),
        ("PLAN-3", "subtasks", "PLAN-5"),
    }


def cloud(fake: FakeJiraCloud) -> JiraCloudProvider:
    creds = JiraCredentials(
        base_url="https://example.atlassian.net", token=SecretStr(TOKEN), email=EMAIL, kind="cloud"
    )
    return JiraCloudProvider(lambda: creds, httpx.Client(transport=httpx.MockTransport(fake)))


def test_cloud_reads_children_page_by_page():
    issues = {"PLAN-1": typed("PLAN-1", "Epic")}
    for n in range(2, 152):
        issues[f"PLAN-{n}"] = typed(f"PLAN-{n}", "Story", parent={"key": "PLAN-1"})
    fake = FakeJiraCloud(issues)
    related = cloud(fake).related(["PLAN-1"], links=False)
    assert len(related) == 150
    pages = [r for r in fake.requests if r.url.path.endswith("/search/jql")]
    assert len(pages) == 2


def test_thirty_epics_in_one_call_stop_at_the_call_cap():
    issues: dict[str, dict] = {}
    epics = [f"PLAN-{n}" for n in range(1, 31)]
    for epic in epics:
        issues[epic] = typed(epic, "Epic")
        for n in range(20):
            key = f"{epic}{n:02d}".replace("PLAN-", "STORY-")
            issues[key] = typed(key, "Story", customfield_10014=epic)
    fake = FakeJira(issues)
    fake.fields = [EPIC_LINK]
    related = dc(fake).related(epics, links=False)
    assert len(related) == MAX_CALL
    assert {r.of for r in related} <= set(epics)
    searches = [r for r in fake.requests if r.url.path.endswith("/search")]
    assert len(searches) == 2


def task(key: str) -> Task:
    return Task(source="jira", key=key, url=f"https://x/{key}", fetched_at="now")


def test_groups_count_everything_and_show_the_first_hundred():
    related = [
        Related(task=task(f"S-{n}"), of="E-1", group="children", label="Child issues", kind="under")
        for n in range(MAX_GROUP + 20)
    ] + [
        Related(task=task("S-0"), of="E-1", group="children", label="Child issues", kind="under"),
        Related(task=task("T-1"), of="E-2", group="subtasks", label="Sub-tasks", kind="under"),
    ]
    (first, second) = group(related, ["E-1", "E-2", "E-3"])
    assert (first.of, first.groups[0].count, len(first.groups[0].tasks)) == ("E-1", 120, 100)
    assert (second.of, second.groups[0].id) == ("E-2", "subtasks")


def test_the_demo_epic_brings_its_stories(client: TestClient):
    answer = client.post(
        "/api/tasks/relations",
        json={"tasks": [{"key": "DEMO-4", "source": "demo"}, {"key": "DEMO-3", "source": "demo"}]},
    )
    assert answer.status_code == 200, answer.json()
    (epic,) = answer.json()["sources"]["demo"]
    assert epic["of"] == "DEMO-4"
    assert [t["key"] for t in epic["groups"][0]["tasks"]] == ["DEMO-1", "DEMO-5", "DEMO-9"]


def test_a_tracker_without_relations_answers_none(client: TestClient):
    answer = client.post(
        "/api/tasks/relations", json={"tasks": [{"key": "owner/repo#1", "source": "github"}]}
    )
    assert answer.json() == {"sources": {}}


def test_linear_brings_sub_issues_of_many_issues_in_one_query():
    from tests.linear_fake import FakeLinear, issue
    from tests.test_linear import provider as linear

    fake = FakeLinear()
    parent = {"identifier": "ENG-1", "title": "Title of ENG-1"}
    fake.issues |= {"ENG-3": issue("ENG-3", parent=parent), "ENG-4": issue("ENG-4", parent=parent)}
    related = linear(fake).related(["acme/ENG-1", "acme/ENG-2", "other/ENG-9"], links=False)
    assert [(r.of, r.group, r.task.key, r.task.type_name) for r in related] == [
        ("acme/ENG-1", "children", "acme/ENG-3", "Sub-issue"),
        ("acme/ENG-1", "children", "acme/ENG-4", "Sub-issue"),
    ]


BLOCKS = {"id": "10000", "name": "Blocks", "inward": "is blocked by", "outward": "blocks"}
RELATES = {"id": "10003", "name": "Relates", "inward": "relates to", "outward": "relates to"}


def test_links_group_by_type_id_and_direction():
    issues = site()
    issues["PLAN-2"]["fields"]["issuelinks"] = [
        {"type": BLOCKS, "inwardIssue": {"key": "PLAN-6"}},
        {"type": RELATES, "outwardIssue": {"key": "PLAN-4"}},
        {"type": BLOCKS, "outwardIssue": {"key": "GONE-1"}},
    ]
    related = [r for r in dc(FakeJira(issues)).related(["PLAN-2"], links=True) if r.kind == "link"]
    assert [(r.group, r.label, r.blocking, r.task.key) for r in related] == [
        ("link:10000:in", "is blocked by", True, "PLAN-6"),
        ("link:10003:out", "relates to", False, "PLAN-4"),
    ]


def test_the_demo_epic_waits_for_a_bug(client: TestClient):
    answer = client.post(
        "/api/tasks/relations", json={"tasks": [{"key": "DEMO-4", "source": "demo"}], "links": True}
    ).json()
    groups = {g["id"]: g for g in answer["sources"]["demo"][0]["groups"]}
    assert groups["link:10000:in"]["blocking"] is True
    assert [t["key"] for t in groups["link:10000:in"]["tasks"]] == ["DEMO-2"]


def test_a_key_jira_cannot_find_keeps_the_others_links():
    issues = site()
    issues["PLAN-2"]["fields"]["issuelinks"] = [{"type": BLOCKS, "inwardIssue": {"key": "PLAN-6"}}]
    related = dc(FakeJira(issues)).related(["PLAN-2", "PLAN-99"], links=True)
    assert [(r.of, r.task.key) for r in related if r.kind == "link"] == [("PLAN-2", "PLAN-6")]


def test_linear_pages_sub_issues_past_its_page_size():
    from tests.linear_fake import FakeLinear, issue
    from tests.test_linear import provider as linear

    fake = FakeLinear()
    parent = {"identifier": "ENG-1", "title": "Title of ENG-1"}
    fake.issues |= {f"ENG-{n}": issue(f"ENG-{n}", parent=parent) for n in range(10, 310)}
    related = linear(fake).related(["acme/ENG-1"], links=False)
    assert len(related) == 300
    bodies = [json.loads(r.content) for r in fake.requests]
    asked = [b for b in bodies if "parent: {id:" in b["query"]]
    assert [b["variables"]["first"] for b in asked] == [250, 250]


PARENT = {"id": "10500", "name": "Hierarchy", "inward": "is child of", "outward": "is parent of"}


def with_child_links(fake: FakeJira, *groups: str) -> JiraDcProvider:
    creds = JiraCredentials(
        base_url="https://jira.example.com", token=SecretStr(TOKEN), child_links=groups
    )
    return JiraDcProvider(lambda: creds, httpx.Client(transport=httpx.MockTransport(fake)))


def test_chosen_link_direction_brings_children_without_links_asked():
    issues = site()
    issues["PLAN-1"]["fields"]["issuelinks"] = [
        {"type": PARENT, "outwardIssue": {"key": "PLAN-6"}},
        {"type": RELATES, "outwardIssue": {"key": "PLAN-4"}},
    ]
    issues["PLAN-6"]["fields"]["issuelinks"] = [{"type": PARENT, "inwardIssue": {"key": "PLAN-1"}}]
    provider = with_child_links(FakeJira(issues), "link:10500:out")
    related = provider.related(["PLAN-1", "PLAN-6"], links=False)
    assert [(r.of, r.group, r.label, r.kind, r.task.key) for r in related] == [
        ("PLAN-1", "children", "Child issues", "under", "PLAN-6")
    ]
    with_links = shape(provider.related(["PLAN-1", "PLAN-6"], links=True))
    assert with_links == {
        ("PLAN-1", "children", "PLAN-6"),
        ("PLAN-1", "link:10003:out", "PLAN-4"),
        ("PLAN-6", "link:10500:in", "PLAN-1"),
    }


def test_a_task_both_parent_child_and_link_child_counts_once():
    issues = site()
    issues["PLAN-1"]["fields"]["issuelinks"] = [{"type": PARENT, "outwardIssue": {"key": "PLAN-2"}}]
    fake = FakeJira(issues)
    fake.fields = [PARENT_LINK]
    related = with_child_links(fake, "link:10500:out").related(["PLAN-1"], links=False)
    [groups] = group(related, ["PLAN-1"])
    assert [(g.id, g.count) for g in groups.groups] == [("children", 1)]


def test_no_child_links_no_link_search():
    fake = FakeJira(site())
    dc(fake).related(["PLAN-1"], links=False)
    assert not [r for r in fake.requests if b"issuelinks" in r.content]


def test_a_sub_task_also_linked_as_a_child_stays_a_sub_task():
    issues = site()
    issues["PLAN-3"]["fields"]["issuelinks"] = [{"type": PARENT, "outwardIssue": {"key": "PLAN-5"}}]
    related = with_child_links(FakeJira(issues), "link:10500:out").related(["PLAN-3"], links=False)
    assert shape(related) == {("PLAN-3", "subtasks", "PLAN-5")}


def test_link_types_in_a_wrong_shape_are_jira_unavailable():
    import pytest

    from app.domain.errors import JiraUnavailable

    fake = FakeJira(site())
    fake.link_types = 42  # type: ignore[assignment]
    with pytest.raises(JiraUnavailable):
        dc(fake).link_types()
