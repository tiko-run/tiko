from typing import NoReturn

from app.domain.caldav import ListTasks
from app.domain.errors import TaskNotFound, ValidationFailed
from app.domain.own_tasks import MAX_TASKS, PREFIX, OwnTask, OwnTasks, number_in
from app.domain.relations import CHILDREN, Related
from app.domain.task_changes import TaskChange, TaskDetails
from app.domain.tasks import OWN, MyTasks, StatusCategory, Task, now_iso

_STATUS: dict[str, tuple[str, StatusCategory]] = {
    "todo": ("To do", "new"),
    "doing": ("In progress", "indeterminate"),
    "done": ("Done", "done"),
}


def to_task(task: OwnTask) -> Task:
    """The task as boards read it. The description stays out: guests get what is here."""
    name, category = _STATUS[task.status]
    return Task(
        source=OWN,
        key=task.id,
        number=f"{PREFIX}-{task.number}",
        summary=task.title,
        status_name=name,
        status_category=category,
        type_name="Task",
        assignee_name=task.assignee_name,
        priority_name=task.priority and task.priority.capitalize(),
        updated=task.updated_at,
        url="",
        fetched_at=now_iso(),
        start=task.start,
        due=task.due,
        start_field="start",
        due_field="due",
    )


def _details(task: OwnTask) -> TaskDetails:
    return TaskDetails(
        task=to_task(task),
        **task.model_dump(include=set(TaskDetails.model_fields) - {"task"}),
    )


class OwnTaskProvider:
    """tiko's own tasks read as any tracker's, and written by the person of the request."""

    source_id = OWN
    source_name = "tiko"
    source_note = None
    base_host = ""

    def __init__(self, own: OwnTasks, person_id: str = "", limit: int = MAX_TASKS) -> None:
        self._own = own
        self._person = person_id
        self._limit = limit

    def check(self) -> str:
        return self.source_name

    def resolve(self, key: str) -> Task:
        return to_task(self._own.get(key))

    def poll(self, keys: list[str]) -> list[Task]:
        found = self._own.repo.get_many(keys)
        return [
            to_task(found[key])
            if key in found
            else Task(source=OWN, key=key, state="not_found", url="", fetched_at=now_iso())
            for key in keys
        ]

    def _refuse(self, *_: object) -> NoReturn:
        raise ValidationFailed("tiko's own tasks are found by words of the title, not by a query.")

    search = jql_vocabulary = jql_values = _refuse

    def find_tasks(self, query: str, list_id: str | None, done: bool, limit: int) -> ListTasks:
        found = self._own.repo.find(query.split(), number_in(query), done, limit)
        return ListTasks(tasks=[to_task(t) for t in found.tasks], total=found.total)

    def has_prefix(self, prefix: str) -> bool:
        # Until the first own task, `TIKO-12` can only be a key of somebody's tracker.
        return prefix == PREFIX and self._own.repo.any()

    def key_for(self, identifier: str) -> str:
        number = number_in(identifier)
        found = self._own.repo.id_of(number) if number else None
        if found is None:
            raise TaskNotFound(f"There is no {identifier} in tiko.")
        return found

    def my_tasks(self, limit: int) -> MyTasks:
        mine = self._own.repo.open_of(self._person, limit)
        return MyTasks([to_task(t) for t in mine.tasks], mine.total > limit, mine.dated > limit)

    def related(self, keys: list[str], links: bool) -> list[Related]:
        return [
            Related(
                task=to_task(task),
                of=task.parent.key,
                group=CHILDREN,
                label="Child tasks",
                kind="under",
            )
            for task in self._own.repo.under(keys)
            if task.parent
        ]

    def details(self, key: str) -> TaskDetails:
        return _details(self._own.get(key))

    def create(self, change: TaskChange) -> Task:
        return to_task(self._own.create(self._person, change, self._limit))

    def change(self, key: str, change: TaskChange, description_version: int | None) -> TaskDetails:
        return _details(self._own.change(key, change, description_version))
