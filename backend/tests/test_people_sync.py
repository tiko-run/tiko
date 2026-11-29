"""Planning a People and teams delivery (spec 060): the pure step, without storage."""

import itertools

import pytest

from app.domain import people_sync
from app.domain.people_sync import DeliveryRefused, PeopleDelivery, plan_people
from app.domain.planning import PlanningPerson

HOOK = "h1"


def person(pid: str, name: str, **more) -> PlanningPerson:
    return PlanningPerson(**{"id": pid, "name": name, "source": "manual", **more})


def plan(current: list[PlanningPerson], people: list[dict], missing: str = "archive"):
    ids = (f"n{n}" for n in itertools.count(1))
    delivery = PeopleDelivery.model_validate({"people": people, "missing": missing})
    return plan_people(current, delivery, HOOK, lambda: next(ids))


def test_a_key_finds_its_person_even_after_a_rename():
    current = [person("p1", "Ann Lee", key="ann@example.com", hook_id=HOOK)]
    out = plan(current, [{"name": "Ann Smith", "key": "ann@example.com", "teams": ["Pay"]}])
    assert [(p.id, p.name, p.teams) for p in out.changed] == [("p1", "Ann Smith", ["Pay"])]
    assert out.counts.changed == 1 and not out.added


def test_an_unknown_key_is_a_new_person_never_a_name_match():
    current = [person("p1", "Ann Lee")]
    out = plan(current, [{"name": "Ann Lee", "key": "ann@example.com"}])
    assert [(p.id, p.key, p.hook_id) for p in out.added] == [("n1", "ann@example.com", HOOK)]
    assert not out.changed


def test_by_name_own_people_first_then_hand_kept():
    current = [person("hand", "Bob"), person("own", "bob", hook_id=HOOK)]
    out = plan(current, [{"name": "Bob"}])
    assert [p.id for p in out.changed] == ["own"]


def test_a_hand_kept_person_matched_by_name_becomes_the_webhooks():
    out = plan([person("hand", "Bob")], [{"name": "bob", "teams": ["Core"]}])
    assert [(p.id, p.hook_id, p.teams) for p in out.changed] == [("hand", HOOK, ["Core"])]


def test_two_candidates_or_a_name_twice_add_new_people_instead_of_guessing():
    current = [person("a", "Bob"), person("b", "Bob")]
    assert [p.id for p in plan(current, [{"name": "Bob"}]).added] == ["n1"]
    twice = plan([person("a", "Ann")], [{"name": "Ann"}, {"name": "ann"}])
    assert [p.id for p in twice.added] == ["n1", "n2"] and not twice.changed


def test_name_matching_skips_people_with_a_key():
    out = plan([person("k", "Ann", key="ann@x")], [{"name": "Ann"}])
    assert [p.id for p in out.added] == ["n1"]


def test_the_same_key_twice_refuses_without_naming_anyone():
    with pytest.raises(DeliveryRefused, match=r"people\[1\]\.key") as refused:
        plan([], [{"name": "Ann", "key": "k"}, {"name": "Bob", "key": "k"}])
    assert "Ann" not in str(refused.value) and "Bob" not in str(refused.value)


def test_people_left_out_are_archived_and_come_back():
    current = [
        person("a", "Ann", hook_id=HOOK),
        person("b", "Bob", hook_id=HOOK, archived=True),
        person("c", "Cid"),
        person("d", "Dan", hook_id="other"),
    ]
    out = plan(current, [{"name": "Bob"}])
    changed = {p.id: p.archived for p in out.changed}
    assert changed == {"a": True, "b": False}
    assert (out.counts.archived, out.counts.unarchived) == (1, 1)


def test_keep_only_adds_and_changes():
    out = plan([person("a", "Ann", hook_id=HOOK)], [{"name": "Bob"}], missing="keep")
    assert not out.changed and [p.name for p in out.added] == ["Bob"]


def test_a_person_of_another_webhook_is_left_and_counted():
    current = [person("d", "Dan", key="dan@x", hook_id="other")]
    out = plan(current, [{"name": "Dan", "key": "dan@x", "teams": ["X"]}])
    assert not out.changed and not out.added and out.counts.owned_elsewhere == 1


def test_nothing_changes_when_the_list_is_the_same():
    current = [person("a", "Ann", teams=["Pay"], hook_id=HOOK)]
    out = plan(current, [{"name": "Ann", "teams": ["Pay", "Pay"]}])
    assert not out.changed and out.counts == people_sync.Counts()


def test_a_workspace_holds_at_most_its_cap(monkeypatch):
    monkeypatch.setattr(people_sync, "MAX_PEOPLE", 2)
    current = [person("a", "Ann", hook_id=HOOK, archived=True)]
    with pytest.raises(DeliveryRefused, match="at most 2 people"):
        plan(current, [{"name": "Ann"}, {"name": "Bob"}, {"name": "Cid"}])


def by_hand(current: list[PlanningPerson], people: list[dict], missing: str = "keep"):
    ids = (f"n{n}" for n in itertools.count(1))
    delivery = PeopleDelivery.model_validate({"people": people, "missing": missing})
    return plan_people(current, delivery, None, lambda: next(ids))


def test_a_name_another_webhook_has_is_theirs_not_a_second_one():
    out = plan([person("d", "Dan", hook_id="other")], [{"name": "Dan"}])
    assert not out.added and out.counts.owned_elsewhere == 1


def test_a_name_twice_in_an_import_stays_another_webhooks():
    out = by_hand([person("d", "Dan", hook_id="other")], [{"name": "Dan"}, {"name": "dan"}])
    assert not out.added and out.counts.owned_elsewhere == 2


def test_an_import_by_hand_changes_hand_kept_people_and_keeps_them_hand_kept():
    current = [person("c", "Cid"), person("w", "Wes", hook_id=HOOK)]
    out = by_hand(current, [{"name": "cid", "teams": ["Core"]}, {"name": "Wes", "teams": ["X"]}])
    assert [(p.id, p.teams, p.hook_id) for p in out.changed] == [("c", ["Core"], None)]
    assert out.counts.owned_elsewhere == 1 and not out.added
    assert [p.hook_id for p in by_hand([], [{"name": "New"}]).added] == [None]


def test_an_import_archives_only_people_typed_by_hand():
    current = [
        person("m", "Mia"),
        person("t", "Tom", source="tracker"),
        person("w", "Wes", hook_id=HOOK),
    ]
    out = by_hand(current, [], missing="archive")
    assert [p.id for p in out.changed] == ["m"] and out.counts.archived == 1
