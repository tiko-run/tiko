import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_tests_run_on_the_python_of_the_images():
    """People run the images, so a newer Python here would let through what fails there."""
    pinned = (ROOT / "backend" / ".python-version").read_text().strip()
    for service in ("backend", "updater"):
        image = re.match(r"FROM python:([\d.]+)-", (ROOT / service / "Dockerfile").read_text())
        assert image and image[1] == pinned, f"{service}/Dockerfile and backend/.python-version"
    assert "{}.{}".format(*sys.version_info) == pinned
