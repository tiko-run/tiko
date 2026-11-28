"""Asking trackers for related tasks (spec 059), one call per tracker, at most MAX_CALL in all."""

from collections.abc import Mapping

from app.domain.ports import KnowsRelations, SnapshotRepo
from app.domain.relations import MAX_CALL, Group, group


def find_related(
    asked: Mapping[tuple[str, str], bool], providers: Mapping[str, object], snapshots: SnapshotRepo
) -> dict[tuple[str, str], list[Group]]:
    """Groups per (tracker, key); links of a tracker when any of its keys wants them. A tracker
    that knows no relations answers none. The tasks join the snapshots, so rows refresh."""
    out: dict[tuple[str, str], list[Group]] = {}
    left = MAX_CALL
    for source in dict.fromkeys(s for s, _ in asked):
        provider = providers.get(source)
        if left <= 0 or not isinstance(provider, KnowsRelations):
            continue
        keys = [k for s, k in asked if s == source]
        related = provider.related(keys, any(asked[(source, k)] for k in keys))[:left]
        left -= len(related)
        snapshots.put_many([r.task for r in related])
        out |= {(source, found.of): found.groups for found in group(related, keys)}
    return out
