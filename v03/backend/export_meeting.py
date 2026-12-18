"""Export only the built-in fictional meeting for view-only public hosting."""
import argparse
import json
from pathlib import Path
import secrets
from shutil import copyfile
import os
import subprocess
from tempfile import TemporaryDirectory

from .app import MISSIONS, ReservationService
from .meeting import populate


def export(output):
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("Choose an empty output directory")
    with TemporaryDirectory() as tmp:
        staff = secrets.token_urlsafe(32)
        service = ReservationService(Path(tmp) / "fixture.sqlite3", staff)
        populate(service, staff)
        snapshot = service.staff_snapshot(staff)
        visit = snapshot["registrations"][0]
        sample = {
            "board": service.display(), "missions": MISSIONS,
            "visit": {field: visit[field] for field in ("id", "day", "size", "windowStart", "preference", "people")},
            "journey": visit["groups"][0]["plan"],
            "windowMinutes": snapshot["config"]["windowMinutes"],
        }
    root = Path(__file__).resolve().parents[1]
    subprocess.run([os.environ.get("HP_NODE", "node"), str(root / "render-meeting.mjs"), str(output)],
                   input=json.dumps(sample), text=True, check=True)
    for name in ("demo.css", "Montserrat.ttf", "Montserrat-OFL.txt"):
        copyfile(root / name, output / name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    export(parser.parse_args().output)
