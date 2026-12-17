from __future__ import annotations

import concurrent.futures
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from v03.backend.app import ApiError, ReservationService


class ReservationServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.database = Path(self.temp.name) / "hub.sqlite3"
        self.staff = "fictional-staff-token"
        self.service = ReservationService(self.database, self.staff)
        self.day = "2027-01-16"
        self.window = 780
        self.service.set_clock(self.staff, "clock-1", self.day, self.window)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def request(self, *, size: int = 1, preference: str = "private", split: bool = False) -> dict:
        return {
            "day": self.day,
            "windowStart": self.window,
            "size": size,
            "preference": preference,
            "splitConsent": split,
            "estimatedArrival": None,
        }

    def register(self, client: str, key: str, **kwargs) -> dict:
        return self.service.register(client, key, self.request(**kwargs))

    def check_in(self, result: dict, key: str) -> dict:
        registration_id = result["registration"]["id"]
        return self.service.check_in(registration_id, result["guestToken"], key)

    def test_idempotent_registration_and_payload_mismatch(self) -> None:
        with self.assertRaisesRegex(ApiError, "client ID"):
            self.service.register("", "missing-client", self.request())
        first = self.register("device-a", "register-1")
        retry = self.register("device-a", "register-1")
        self.assertEqual(first, retry)
        with closing(sqlite3.connect(self.database)) as db:
            stored = db.execute(
                "SELECT response_json FROM idempotency WHERE actor = ? AND command_key = ?",
                ("anonymous:device-a", "register-1"),
            ).fetchone()[0]
        self.assertNotIn(first["guestToken"], stored)
        snapshot = self.service.staff_snapshot(self.staff)
        self.assertEqual(len(snapshot["registrations"]), 1)
        with self.assertRaisesRegex(ApiError, "different payload"):
            self.service.register("device-a", "register-1", self.request(size=2))

    def test_two_devices_compete_for_last_advance_credit(self) -> None:
        for index in range(3):
            self.register(f"seed-{index}", f"seed-{index}")

        def attempt(index: int):
            try:
                return self.register(f"device-{index}", "last-credit")
            except ApiError as error:
                return error.code

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(attempt, range(2)))
        self.assertEqual(sum(isinstance(item, dict) for item in results), 1)
        self.assertEqual(results.count("window_full"), 1)
        self.assertEqual(len(self.service.staff_snapshot(self.staff)["registrations"]), 4)

    def test_atomic_room_schedule_rejects_stale_last_slot(self) -> None:
        first = self.register("large-a", "register-large-a", size=8, split=True)
        second = self.register("large-b", "register-large-b", size=8, split=True)
        self.check_in(first, "check-a")
        self.check_in(second, "check-b")
        first_id = first["registration"]["id"]
        second_id = second["registration"]["id"]
        option = "new:private:795"

        def reserve(registration_id: str, token: str, key: str):
            try:
                return self.service.confirm_tee(registration_id, option, key, guest_token=token)
            except ApiError as error:
                return error.code

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            futures = [
                pool.submit(reserve, first_id, first["guestToken"], "tee-a"),
                pool.submit(reserve, second_id, second["guestToken"], "tee-b"),
            ]
            results = [future.result() for future in futures]
        self.assertEqual(sum(isinstance(item, dict) for item in results), 1)
        self.assertEqual(results.count("tee_option_stale"), 1)
        snapshot = self.service.staff_snapshot(self.staff)
        self.assertEqual(len(snapshot["groups"]), 2)
        reservations = snapshot["roomReservations"]
        self.assertEqual(len(reservations), 6)
        for index, booking in enumerate(reservations):
            for other in reservations[index + 1 :]:
                if booking["day"] == other["day"] and booking["room"] == other["room"]:
                    self.assertTrue(booking["end"] <= other["start"] or other["end"] <= booking["start"])

    def test_private_and_social_permissions(self) -> None:
        private = self.register("private", "private", preference="private")
        social = self.register("social", "social", preference="social")
        self.check_in(private, "check-private")
        self.check_in(social, "check-social")
        private_id = private["registration"]["id"]
        social_id = social["registration"]["id"]
        private_options = self.service.tee_options(private_id, guest_token=private["guestToken"])
        self.assertTrue(all(item["mode"] == "private" and "groupId" not in item for item in private_options))
        self.service.confirm_tee(private_id, private_options[0]["key"], "tee-private", guest_token=private["guestToken"])
        social_options = self.service.tee_options(social_id, guest_token=social["guestToken"])
        self.assertFalse(any(item.get("groupId") for item in social_options))

    def test_guest_scope_and_staff_auth_are_enforced(self) -> None:
        first = self.register("a", "a")
        second = self.register("b", "b")
        with self.assertRaisesRegex(ApiError, "cannot access"):
            self.service.guest_snapshot(second["registration"]["id"], first["guestToken"])
        with self.assertRaisesRegex(ApiError, "staff authorization"):
            self.service.staff_snapshot("wrong-token")

    def test_passport_checkout_and_persistence(self) -> None:
        result = self.register("journey", "journey", preference="private")
        registration_id = result["registration"]["id"]
        person_id = result["registration"]["people"][0]["id"]
        self.check_in(result, "journey-check")
        option = self.service.tee_options(registration_id, guest_token=result["guestToken"])[0]
        self.service.confirm_tee(registration_id, option["key"], "journey-tee", guest_token=result["guestToken"])
        with self.assertRaisesRegex(ApiError, "prior golf stage"):
            self.service.stamp(self.staff, "bad-stamp", registration_id, person_id, "Par 5")
        for index, mission in enumerate(["Warm Up", "Par 5", "Longest Drive", "Nearest to the Pin"]):
            self.service.stamp(self.staff, f"stamp-{index}", registration_id, person_id, mission)
        with self.assertRaisesRegex(ApiError, "still scheduled"):
            self.service.checkout(self.staff, "early-checkout", registration_id)
        self.service.set_clock(self.staff, "clock-close", self.day, 900)
        departed = self.service.checkout(self.staff, "checkout", registration_id)
        self.assertEqual(departed["registration"]["status"], "departed")
        reopened = ReservationService(self.database, self.staff)
        saved = reopened.guest_snapshot(registration_id, result["guestToken"])
        self.assertEqual(saved["registration"]["status"], "departed")
        self.assertEqual(saved["registration"]["people"][0]["stamps"][-1], "Nearest to the Pin")

    def test_audit_uses_database_timestamp(self) -> None:
        self.register("audit", "audit")
        with closing(sqlite3.connect(self.database)) as db:
            rows = db.execute("SELECT occurred_at, action FROM audit_log ORDER BY id").fetchall()
        self.assertGreaterEqual(len(rows), 2)
        self.assertTrue(all(item[0].endswith("Z") for item in rows))
        self.assertEqual(rows[-1][1], "registration.create")


if __name__ == "__main__":
    unittest.main()
