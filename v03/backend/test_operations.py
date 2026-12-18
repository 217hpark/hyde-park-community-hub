import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from v03.backend.activities import activity_command
from v03.backend.app import ApiError, MISSIONS, ReservationService


class OperationsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "fixture.db"
        self.staff = "fictional-station"
        self.hub = ReservationService(self.path, self.staff)
        self.day = self.hub.public_config()["clock"]["day"]

    def register(self, device="device", **fields):
        request = dict(day=self.day, windowStart=660, preference="private", size=1, splitConsent=False)
        return self.hub.register(device, "advance", {**request, **fields})

    def op(self, action, key, **payload):
        return self.hub.staff_operation(self.staff, key, action, payload)

    def test_release_walk_in_and_restart(self):
        advance = self.register()
        self.op("release", "release", windowStart=660)
        with self.assertRaisesRegex(ApiError, "closed"):
            self.register("second")
        payload = dict(size=2, preference="social", splitConsent=False)
        first = self.op("walk-in", "walk", **payload)
        self.assertEqual(first["registration"]["status"], "checked-in")
        self.assertLessEqual(first["wait"], 30)
        self.hub = ReservationService(self.path, "rotated-staff-credential")
        self.staff = "rotated-staff-credential"
        self.assertEqual(first, self.op("walk-in", "walk", **payload))
        self.hub.guest_snapshot(first["registration"]["id"], first["guestToken"])
        self.assertEqual(advance, self.register())
        self.assertEqual(len(self.hub.staff_snapshot(self.staff)["registrations"]), 2)

    def test_protected_queue_and_split_consent(self):
        with self.assertRaisesRegex(ApiError, "split"):
            self.op("walk-in", "large", size=8, preference="private", splitConsent=False)
        self.op("walk-in", "one", size=8, preference="private", splitConsent=True)
        self.op("release", "release", windowStart=660)
        before = self.hub.staff_snapshot(self.staff)
        with self.assertRaisesRegex(ApiError, "wait"):
            self.op("walk-in", "too-long", size=8, preference="private", splitConsent=True)
        self.assertEqual(before, self.hub.staff_snapshot(self.staff))

    def test_late_move_and_expired_release(self):
        first = self.register()
        other = self.register("other")
        self.hub.set_clock(self.staff, "clock", self.day, 780)
        rid = first["registration"]["id"]
        self.op("late-check-in", "move", id=rid)
        moved = self.hub.guest_snapshot(rid, first["guestToken"])["registration"]
        self.assertEqual((moved["originalWindowStart"], moved["windowStart"]), (660, 780))
        self.assertEqual(self.op("no-shows", "review")["ids"], [other["registration"]["id"]])

    def test_config_only_on_empty_event(self):
        settings = dict(open=600, close=1140, roomCounts=[2,4,2], stageMinutes=[15,30,30],
                        transition=5, orientation=10, waitTarget=30, utilization=.8, advanceShare=.8, guestLimit=24)
        self.op("settings", "apply", **settings)
        self.assertEqual(self.hub.public_config()["clock"]["minute"], 600)
        self.register(windowStart=600)
        with self.assertRaisesRegex(ApiError, "Reset"):
            self.op("settings", "second", **settings)

    def test_social_cancellation_and_attendance(self):
        a, b = self.register("one", preference="social"), self.register("two", preference="flexible")
        for item in [a,b]:
            self.hub.check_in(item["registration"]["id"],item["guestToken"],"check")
        ra, rb = a["registration"]["id"], b["registration"]["id"]
        first = self.hub.confirm_tee(ra, "new:social:675", "tee", guest_token=a["guestToken"])
        gid = first["registration"]["groupIds"][0]
        self.hub.confirm_tee(rb, "join:"+gid, "tee", guest_token=b["guestToken"])
        self.hub.cancel(ra, a["guestToken"], "cancel")
        view = self.hub.staff_snapshot(self.staff)
        self.assertEqual(view["groups"][0]["size"], 1)
        self.assertEqual(self.hub.guest_snapshot(rb, b["guestToken"])["registration"]["groups"][0]["passports"], [rb+"-P1"])
        self.assertEqual(len(view["roomReservations"]), 3)
        self.hub.cancel(rb, b["guestToken"], "cancel")
        self.assertEqual(self.hub.staff_snapshot(self.staff)["roomReservations"], [])

    def test_station_eligibility_scores_draw_and_reward(self):
        adv = self.register(size=2)
        rid, token = adv["registration"]["id"], adv["guestToken"]
        self.hub.check_in(rid, token, "check")
        self.hub.confirm_tee(rid, "new:private:675", "tee", guest_token=token)
        one, two = [p["id"] for p in adv["registration"]["people"]]
        def staff(action, key, **fields):
            return activity_command(self.hub, self.staff, action, key, fields)
        with self.assertRaisesRegex(ApiError, "six"):
            staff("reward", "early", person=one)
        for person in (one,two):
            for mission in MISSIONS:
                self.hub.stamp(self.staff, person+mission, rid, person, mission)
        for person, drive, pin in [(one,210,8),(two,150,3)]:
            staff("score", person+"drive", person=person, activity="Longest Drive", distance=drive)
            staff("score", person+"pin", person=person, activity="Nearest to the Pin", distance=pin)
        staff("score", "worse", person=one, activity="Longest Drive", distance=100)
        staff("announce", "message", message="Welcome, fictional golfers.")
        scores = self.hub.display()["scores"]
        self.assertEqual([r["person"] for r in scores], [one,two,two,one])
        self.assertEqual(scores[0]["distance"], 210)
        self.assertEqual(staff("reward", "issue", person=one),staff("reward", "issue", person=one))
        with self.assertRaisesRegex(ApiError, "issued"):
            staff("reward", "again", person=one)
        entry = dict(person=one)
        activity_command(self.hub, token, "enter-draw", "entry", entry, rid)
        with self.assertRaisesRegex(ApiError, "cannot access"):
            activity_command(self.hub, "another-pass", "enter-draw", "entry", entry, rid)
        self.assertEqual(staff("draw", "draw")["winner"], one)
        with self.assertRaisesRegex(ApiError, "eligible"):
            staff("draw", "empty")
        public = self.hub.display()
        self.assertEqual(public["announcements"], ["Welcome, fictional golfers."])
        self.assertNotIn(token, json.dumps(public))
        self.assertEqual(self.hub.guest_snapshot(rid, token)["registration"]["people"][0]["reward"], True)

    def test_populated_meeting_has_ranked_scores_and_one_winner(self):
        from v03.backend.meeting import populate
        populate(self.hub, self.staff)
        board = self.hub.display()
        drive = [row for row in board["scores"] if row["activity"] == "Longest Drive"]
        pin = [row for row in board["scores"] if row["activity"] == "Nearest to the Pin"]
        self.assertEqual([row["distance"] for row in drive], [248.5, 236, 221])
        self.assertEqual([round(row["distance"] * 36) for row in pin], [9, 18, 32])
        self.assertEqual(board["winners"], [drive[0]["person"]])
        self.assertEqual(len(board["announcements"]), 1)
        self.assertNotIn("guestToken", json.dumps(board))

    def test_public_export_contains_only_fixture_pages_and_static_assets(self):
        from v03.backend.export_meeting import export
        output = self.path.parent / "public"
        export(output)
        self.assertEqual({p.name for p in output.iterdir()}, {
            "index.html", "navigation.js", "preview.css", "demo.css", "Montserrat.ttf", "Montserrat-OFL.txt",
        })
        page = (output / "index.html").read_text()
        self.assertEqual(page.count('data-panel="'), 10)
        for value in ["248.5 yd", "9 in", "Registration is closed", 'href="#rewards"']:
            self.assertIn(value, page)
        for value in ["<form", "/api/", "guestToken", "Authorization", "127.0.0.1"]:
            self.assertNotIn(value, page)
        with self.assertRaisesRegex(ValueError, "empty"):
            export(output)

    def test_backup_restores_event_passes_and_retries(self):
        first = self.register()
        backup = self.path.with_name("backup.sqlite3")
        with closing(sqlite3.connect(self.path)) as live, closing(sqlite3.connect(backup)) as saved:
            live.backup(saved)
            self.assertEqual(saved.execute("PRAGMA integrity_check").fetchone()[0], "ok")
        self.hub = ReservationService(backup, "new-local-staff")
        self.assertEqual(self.register(), first)
        self.hub.guest_snapshot(first["registration"]["id"], first["guestToken"])

    def test_audit_and_staff_scope(self):
        before = self.hub.public_config()["revision"]
        with self.assertRaisesRegex(ApiError, "staff authorization"):
            self.hub.staff_operation("invalid", "walk", "walk-in", {})
        self.assertEqual(self.hub.public_config()["revision"], before)
        self.register()
        with closing(sqlite3.connect(self.path)) as db:
            details = json.loads(db.execute("SELECT detail_json FROM audit_log").fetchone()[0])
            self.assertEqual(details["eventMinute"], 660)
            with self.assertRaisesRegex(sqlite3.IntegrityError, "append-only"):
                db.execute("UPDATE audit_log SET action='change'")
