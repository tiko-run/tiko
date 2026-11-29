from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field

from app.api.deps import CurrentPerson, WorkspaceAdmin, members
from app.domain.errors import ValidationFailed
from app.domain.members import Members
from app.domain.people_sync import MAX_DELIVERY, Counts, DeliveryRefused, PeopleDelivery
from app.domain.planning import (
    MAX_WEEKS,
    DaysOff,
    FieldChange,
    FieldIn,
    PersonChange,
    PersonIn,
    PersonName,
    Planning,
    PlanningChange,
    PlanningField,
    PlanningPerson,
    PlanningView,
    SavedView,
    StageType,
    Teams,
    TimeOffIn,
    TypeChange,
    TypeIn,
    ViewIn,
    Workload,
)

router = APIRouter(prefix="/planning", tags=["planning"])


def planning(request: Request) -> Planning:
    return request.app.state.planning


PlanningDep = Annotated[Planning, Depends(planning)]


@router.get("")
def get_planning(person: CurrentPerson, service: PlanningDep, request: Request) -> PlanningView:
    return service.view()


@router.patch("")
def change_planning(
    body: PlanningChange, admin: WorkspaceAdmin, service: PlanningDep
) -> PlanningView:
    return service.set_enabled(body.enabled)


@router.post("/types")
def add_type(body: TypeIn, person: CurrentPerson, service: PlanningDep) -> StageType:
    return service.add_type(body)


@router.patch("/types/{type_id}")
def change_type(
    type_id: str, body: TypeChange, person: CurrentPerson, service: PlanningDep
) -> StageType:
    return service.change_type(type_id, body)


@router.post("/people")
def add_person(body: PersonIn, person: CurrentPerson, service: PlanningDep) -> PlanningPerson:
    return service.add_person(body)


class ImportedPerson(BaseModel):
    name: PersonName
    teams: Teams = []


class ImportIn(BaseModel):
    people: list[ImportedPerson] = Field(max_length=MAX_DELIVERY)
    # People typed by hand who are not in the file are archived.
    archive_missing: bool = False
    # Answers what would change, and changes nothing.
    dry_run: bool = False


class ImportOut(BaseModel):
    counts: Counts
    added: list[str]
    changed: list[str]
    archived: list[str]
    dry_run: bool


@router.post("/people/import")
def import_people(body: ImportIn, admin: WorkspaceAdmin, service: PlanningDep) -> ImportOut:
    """People from a file or a pasted table, by the webhook's rules, kept by hand (spec 060)."""
    delivery = PeopleDelivery(
        people=[p.model_dump() for p in body.people],
        missing="archive" if body.archive_missing else "keep",
    )
    try:
        planned = service.import_people(delivery, dry=body.dry_run)
    except DeliveryRefused as refused:
        raise ValidationFailed(str(refused)) from None
    return ImportOut(
        counts=planned.counts,
        added=[p.name for p in planned.added],
        changed=[p.name for p in planned.changed if not p.archived],
        archived=[p.name for p in planned.changed if p.archived],
        dry_run=body.dry_run,
    )


@router.patch("/people/{person_id}")
def change_person(
    person_id: str, body: PersonChange, person: CurrentPerson, service: PlanningDep
) -> PlanningPerson:
    return service.change_person(person_id, body)


@router.post("/people/{person_id}/off")
def add_off(
    person_id: str, body: TimeOffIn, person: CurrentPerson, service: PlanningDep
) -> PlanningPerson:
    return service.add_off(person_id, body)


@router.delete("/people/{person_id}/off/{off_id}")
def remove_off(
    person_id: str, off_id: str, person: CurrentPerson, service: PlanningDep
) -> PlanningPerson:
    return service.remove_off(person_id, off_id)


@router.post("/fields")
def add_field(body: FieldIn, person: CurrentPerson, service: PlanningDep) -> PlanningField:
    return service.add_field(body)


@router.patch("/fields/{field_id}")
def change_field(
    field_id: str, body: FieldChange, person: CurrentPerson, service: PlanningDep
) -> PlanningField:
    return service.change_field(field_id, body)


@router.post("/views")
def add_view(body: ViewIn, person: CurrentPerson, service: PlanningDep) -> SavedView:
    return service.add_view(body)


@router.put("/days-off")
def set_days_off(body: DaysOff, person: CurrentPerson, service: PlanningDep) -> DaysOff:
    return service.set_days_off(body)


@router.delete("/views/{view_id}", status_code=204)
def remove_view(view_id: str, person: CurrentPerson, service: PlanningDep) -> Response:
    service.remove_view(view_id)
    return Response(status_code=204)


@router.get("/people/{person_id}/workload")
def get_workload(
    person_id: str,
    person: CurrentPerson,
    service: PlanningDep,
    access: Annotated[Members, Depends(members)],
    start: Annotated[date | None, Query(alias="from")] = None,
    weeks: Annotated[int, Query(ge=1, le=MAX_WEEKS)] = 12,
) -> Workload:
    return service.workload(
        person_id,
        start or date.today(),
        weeks,
        lambda board_id: access.role(person, board_id) is not None,
    )
