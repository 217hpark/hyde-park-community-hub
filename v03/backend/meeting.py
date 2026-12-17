"""Run a populated, disposable event on its own loopback port."""
import argparse
import os
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory

from .activities import activity_command
from .app import MISSIONS, ReservationService
from .server import CommunityHubHandler, ThreadingHTTPServer


def populate(service, staff):
    """Create one fictional party and verified results through ordinary commands."""
    config = service.public_config()["config"]
    day, start = config["days"][0], config["arrivalStarts"][0]
    booking = service.register("meeting-fixture", "party", {
        "day": day, "windowStart": start, "size": 3, "preference": "private", "splitConsent": False,
    })
    reg = booking["registration"]
    rid, token = reg["id"], booking["guestToken"]
    service.check_in(rid, token, "arrive")
    option = service.tee_options(rid, guest_token=token)[0]
    assigned = service.confirm_tee(rid, option["key"], "schedule", guest_token=token)
    plan = assigned["registration"]["groups"][0]["plan"]

    service.set_clock(staff, "final-stage", day, plan[-1]["end"])
    for person, drive_yards, pin_inches in zip(reg["people"], [248.5, 236, 221], [32, 9, 18]):
        pid = person["id"]
        for mission in MISSIONS:
            service.stamp(staff, f"{pid}-{mission}", rid, pid, mission)
        for activity, distance in [("Longest Drive", drive_yards), ("Nearest to the Pin", pin_inches / 36)]:
            activity_command(service, staff, "score", f"{pid}-{activity}-score",
                             {"person": pid, "activity": activity, "distance": distance})
    first = reg["people"][0]["id"]
    activity_command(service, token, "enter-draw", "opt-in", {"person": first}, rid)
    activity_command(service, staff, "reward", "claim", {"person": first})
    activity_command(service, staff, "draw", "draw", {})
    activity_command(service, staff, "announce", "welcome", {"message":
        "The opening group has finished. Both challenge leaderboards are live."})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8082)
    args = parser.parse_args()
    staff = os.environ.get("HP_DEMO_STAFF_TOKEN") or secrets.token_urlsafe(32)
    with TemporaryDirectory(prefix="hyde-meeting-") as directory:
        service = ReservationService(Path(directory) / "meeting.sqlite3", staff)
        populate(service, staff)
        CommunityHubHandler.service = service
        with ThreadingHTTPServer(("127.0.0.1", args.port), CommunityHubHandler) as server:
            if not os.environ.get("HP_DEMO_STAFF_TOKEN"):
                print(f"Temporary staff token: {staff}", flush=True)
            print(f"Meeting hub: http://127.0.0.1:{server.server_port}/v03/guest.html", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass


if __name__ == "__main__":
    main()
