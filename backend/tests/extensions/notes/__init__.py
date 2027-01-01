"""A made-up extension for the tests: one line of text per workspace."""

from importlib.resources import files

from app.extensions import Extension, Host, Started


def start(host: Host) -> Started:
    return Started()


extension = Extension(contract=1, migrations=files(__name__) / "migrations", start=start)
