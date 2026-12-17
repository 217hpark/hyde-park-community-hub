from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import secrets
import sqlite3
import os
import subprocess
from .activities import board
from contextlib import closing, contextmanager
from pathlib import Path
from typing import Any, Callable


MISSIONS = ["Booking", "Access", "Warm Up", "Par 5", "Longest Drive", "Nearest to the Pin"]
DEFAULT_CONFIG = {
    "rooms": 8,
    "windowMinutes": 120,
    "utilization": 0.8,
    "advanceShare": 0.8,
    "maxGroup": 4,
    "stages": [
        {"name": "Warm Up", "rooms": [1, 2], "minutes": 15},
        {"name": "Par 5", "rooms": [3, 4, 5, 6], "minutes": 30},
        {"name": "Combined Challenges", "rooms": [7, 8], "minutes": 30},
    ],
    "transition": 5,
    "days": ["2027-01-16", "2027-01-17"],
    "open": 660,
    "close": 1140,
    "arrivalStarts": [660, 780, 900],
    "grid": 15,
    "orientation": 10,
    "waitTarget": 30,
    "guestLimit": 24,
}


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _capacity(config: dict[str, Any]) -> dict[str, int | float]:
    rates = [60 * len(stage["rooms"]) / stage["minutes"] for stage in config["stages"]]
    throughput = min(rates)
    groups = math.floor(throughput * config["windowMinutes"] / 60 * config["utilization"])
    advance = math.floor(groups * config["advanceShare"])
    return {"groups": groups, "advance": advance, "walkIn": groups - advance, "throughput": throughput}


def _ceil_grid(value: int, grid: int) -> int:
    return math.ceil(value / grid) * grid


class ReservationService:
    """SQLite-backed command service. All mutations use BEGIN IMMEDIATE."""

    def __init__(self, database: str | Path, staff_token: str, config: dict[str, Any] | None = None):
        self.database = str(database)
        self.staff_token_hash = _hash(staff_token)
        self.config = json.loads(json.dumps(config or DEFAULT_CONFIG))
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.database, timeout=10, isolation_level=None, check_same_thread=False)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("PRAGMA busy_timeout = 10000")
        return db

    def _initialize(self) -> None:
        schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf-8")
        with closing(self._connect()) as db:
            db.executescript(schema)
            db.execute("PRAGMA journal_mode = WAL")
            db.execute("INSERT OR IGNORE INTO service_keys VALUES ('guest', ?)", (secrets.token_bytes(32),))
            self.guest_token_secret = db.execute("SELECT value FROM service_keys WHERE purpose='guest'").fetchone()[0]
            db.execute(
                "INSERT OR IGNORE INTO event_state(id, config_json, current_day, current_minute) VALUES(1, ?, ?, ?)",
                (_json(self.config), self.config["days"][0], self.config["open"]),
            )

    @contextmanager
    def _write(self):
        db = self._connect()
        try:
            db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def _event(self, db: sqlite3.Connection) -> tuple[dict[str, Any], str, int, int]:
        row = db.execute("SELECT * FROM event_state WHERE id = 1").fetchone()
        return json.loads(row["config_json"]), row["current_day"], row["current_minute"], row["revision"]

    def _staff(self, token: str | None) -> None:
        if not token or not secrets.compare_digest(_hash(token), self.staff_token_hash):
            raise ApiError(401, "staff_auth_required", "Valid staff authorization is required")

    def _guest(self, db: sqlite3.Connection, registration_id: str, token: str | None) -> sqlite3.Row:
        row = db.execute("SELECT * FROM registrations WHERE id = ?", (registration_id,)).fetchone()
        if not row or not token or not secrets.compare_digest(_hash(token), row["guest_token_hash"]):
            raise ApiError(403, "guest_scope_denied", "This pass cannot access that registration")
        return row

    def _command(
        self,
        actor: str,
        role: str,
        key: str,
        action: str,
        target: str | None,
        payload: dict[str, Any],
        apply: Callable[[sqlite3.Connection], dict[str, Any]],
        guest_token: str | None = None,
    ) -> dict[str, Any]:
        if not actor or not key or len(key) > 128:
            raise ApiError(400, "invalid_command", "Actor and Idempotency-Key are required")
        fingerprint = _hash(_json([action, target, payload]))
        with self._write() as db:
            if actor.startswith("guest:"):
                self._guest(db, actor.removeprefix("guest:"), guest_token)
            prior = db.execute(
                "SELECT payload_hash, response_json FROM idempotency WHERE actor = ? AND command_key = ?",
                (actor, key),
            ).fetchone()
            if prior:
                if prior["payload_hash"] != fingerprint:
                    raise ApiError(409, "idempotency_mismatch", "Idempotency-Key was reused with a different payload")
                restored = json.loads(prior["response_json"])
                if action in {"registration.create", "walk-in"}:
                    restored["guestToken"] = self._guest_token(actor, key)
                return restored
            response = apply(db)
            revision = db.execute("SELECT revision FROM event_state WHERE id = 1").fetchone()[0] + 1
            db.execute("UPDATE event_state SET revision = ? WHERE id = 1", (revision,))
            response = {**response, "revision": revision}
            _, event_day, event_minute, _ = self._event(db)
            db.execute(
                "INSERT INTO audit_log(actor, role, action, target, detail_json) VALUES(?, ?, ?, ?, ?)",
                (actor, role, action, target or response.get("registration", {}).get("id"),
                 _json({"eventDay": event_day, "eventMinute": event_minute, **{k: payload[k] for k in ("optionKey", "splitConsent", "preference", "mission") if k in payload},
                        "payloadHash": fingerprint})),
            )
            stored_response = {name: value for name, value in response.items() if name != "guestToken"}
            db.execute(
                "INSERT INTO idempotency(actor, command_key, payload_hash, response_json) VALUES(?, ?, ?, ?)",
                (actor, key, fingerprint, _json(stored_response)),
            )
            return response

    def _guest_token(self, actor: str, key: str) -> str:
        digest = hmac.new(self.guest_token_secret, _json([actor, key]).encode(), hashlib.sha256).digest()
        return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")

    def set_clock(self, staff_token: str, key: str, day: str, minute: int) -> dict[str, Any]:
        self._staff(staff_token)
        payload = {"day": day, "minute": minute}

        def apply(db: sqlite3.Connection) -> dict[str, Any]:
            config, _, _, _ = self._event(db)
            if day not in config["days"] or not isinstance(minute, int) or minute < config["open"] or minute > config["close"]:
                raise ApiError(400, "invalid_clock", "Demo clock is outside configured event hours")
            db.execute("UPDATE event_state SET current_day = ?, current_minute = ? WHERE id = 1", (day, minute))
            return {"clock": {"day": day, "minute": minute}}

        return self._command("staff", "staff", key, "clock.set", day, payload, apply)

    def register(self, client_id: str, key: str, payload: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(client_id, str) or not client_id or len(client_id) > 128:
            raise ApiError(400, "client_id_required", "A stable local client ID is required")
        actor = f"anonymous:{client_id}"

        def apply(db: sqlite3.Connection) -> dict[str, Any]:
            config, event_day, now, _ = self._event(db)
            day = payload.get("day")
            window = payload.get("windowStart")
            size = payload.get("size")
            preference = payload.get("preference")
            split = payload.get("splitConsent") is True
            estimate = payload.get("estimatedArrival")
            if day not in config["days"] or window not in config["arrivalStarts"]:
                raise ApiError(400, "invalid_window", "Choose a configured event arrival window")
            if day < event_day or (day == event_day and now >= window + config["windowMinutes"]):
                raise ApiError(409, "expired", "Choose a current or future arrival window")
            if db.execute("SELECT 1 FROM released_windows WHERE day=? AND start=?", (day, window)).fetchone():
                raise ApiError(409, "closed", "Advance registration has closed for this window")
            if type(size) is not int or not 1 <= size <= 8 or preference not in ("private", "social", "flexible"):
                raise ApiError(400, "invalid_registration", "Party size or playing preference is invalid")
            if size > config["maxGroup"] and not split:
                raise ApiError(400, "split_consent_required", "Larger parties must agree before being split")
            if estimate is not None and (not isinstance(estimate, int) or not window <= estimate < window + config["windowMinutes"]):
                raise ApiError(400, "invalid_arrival_estimate", "Estimated arrival must be inside the arrival window")
            credits = math.ceil(size / config["maxGroup"])
            used = db.execute(
                "SELECT COALESCE(SUM(CASE WHEN source='advance' THEN credits ELSE 0 END), 0), COALESCE(SUM(size), 0) FROM registrations "
                "WHERE day = ? AND window_start = ? AND status NOT IN ('cancelled', 'no-show')",
                (day, window),
            ).fetchone()
            cap = _capacity(config)
            if used[0] + credits > cap["advance"] or used[1] + size > config["guestLimit"]:
                raise ApiError(409, "window_full", "Arrival window capacity has been reached")
            sequence = db.execute("SELECT COUNT(*) + 1 FROM registrations").fetchone()[0]
            registration_id = f"R{sequence}"
            while db.execute("SELECT 1 FROM registrations WHERE id = ?", (registration_id,)).fetchone():
                sequence += 1
                registration_id = f"R{sequence}"
            guest_token = self._guest_token(actor, key)
            db.execute(
                "INSERT INTO registrations(id, guest_token_hash, day, window_start, estimated_arrival, size, preference, source, split_consent, credits, status) "
                "VALUES(?, ?, ?, ?, ?, ?, ?, 'advance', ?, ?, 'registered')",
                (registration_id, _hash(guest_token), day, window, estimate, size, preference, int(split), credits),
            )
            for ordinal in range(1, size + 1):
                db.execute(
                    "INSERT INTO participants(id, registration_id, ordinal) VALUES(?, ?, ?)",
                    (f"{registration_id}-P{ordinal}", registration_id, ordinal),
                )
            return {"registration": self._registration(db, registration_id), "guestToken": guest_token}

        return self._command(actor, "guest", key, "registration.create", None, payload, apply)

    def check_in(self, registration_id: str, guest_token: str | None, key: str, staff_token: str | None = None) -> dict[str, Any]:
        role = "staff" if staff_token else "guest"
        if staff_token:
            self._staff(staff_token)
            actor = "staff"
        else:
            actor = f"guest:{registration_id}"
        payload = {"registrationId": registration_id}

        def apply(db: sqlite3.Connection) -> dict[str, Any]:
            row = db.execute("SELECT * FROM registrations WHERE id = ?", (registration_id,)).fetchone()
            if staff_token is None:
                row = self._guest(db, registration_id, guest_token)
            if not row:
                raise ApiError(404, "registration_not_found", "Registration was not found")
            config, day, now, _ = self._event(db)
            if row["day"] != day or row["status"] != "registered":
                raise ApiError(409, "check_in_unavailable", "Registration is not awaiting check-in today")
            if not row["window_start"] <= now < row["window_start"] + config["windowMinutes"]:
                raise ApiError(409, "outside_arrival_window", "Check-in is outside the arrival window; ask staff for assistance")
            db.execute("UPDATE registrations SET status = 'checked-in', checked_in_at = ? WHERE id = ?", (now, registration_id))
            return {"registration": self._registration(db, registration_id)}

        return self._command(actor, role, key, "registration.check-in", registration_id, payload, apply, guest_token)

    def tee_options(self, registration_id: str, guest_token: str | None = None, staff_token: str | None = None) -> list[dict[str, Any]]:
        with closing(self._connect()) as db:
            db.execute("BEGIN")
            if staff_token:
                self._staff(staff_token)
                row = db.execute("SELECT * FROM registrations WHERE id = ?", (registration_id,)).fetchone()
            else:
                row = self._guest(db, registration_id, guest_token)
            if not row:
                raise ApiError(404, "registration_not_found", "Registration was not found")
            return self._tee_options(db, row, include_later=bool(staff_token))

    def confirm_tee(
        self,
        registration_id: str,
        option_key: str,
        key: str,
        guest_token: str | None = None,
        staff_token: str | None = None,
    ) -> dict[str, Any]:
        role = "staff" if staff_token else "guest"
        if staff_token:
            self._staff(staff_token)
            actor = "staff"
        else:
            actor = f"guest:{registration_id}"
        payload = {"registrationId": registration_id, "optionKey": option_key}

        def apply(db: sqlite3.Connection) -> dict[str, Any]:
            if staff_token:
                row = db.execute("SELECT * FROM registrations WHERE id = ?", (registration_id,)).fetchone()
            else:
                row = self._guest(db, registration_id, guest_token)
            if not row:
                raise ApiError(404, "registration_not_found", "Registration was not found")
            option = next((item for item in self._tee_options(db, row, include_later=bool(staff_token)) if item["key"] == option_key), None)
            if not option:
                raise ApiError(409, "tee_option_stale", "Tee time is no longer available; refresh options")
            participants = [item[0] for item in db.execute("SELECT id FROM participants WHERE registration_id = ? ORDER BY ordinal", (registration_id,))]
            if option.get("groupId"):
                group_id = option["groupId"]
                db.execute("UPDATE groups SET size = size + ? WHERE id = ?", (row["size"], group_id))
                for participant in participants:
                    db.execute(
                        "INSERT INTO group_members(group_id, registration_id, participant_id) VALUES(?, ?, ?)",
                        (group_id, registration_id, participant),
                    )
            else:
                offset = 0
                for planned in option["groups"]:
                    group_id = "G" + secrets.token_hex(6)
                    db.execute(
                        "INSERT INTO groups(id, day, start, size, mode) VALUES(?, ?, ?, ?, ?)",
                        (group_id, row["day"], option["start"], planned["size"], option["mode"]),
                    )
                    for participant in participants[offset : offset + planned["size"]]:
                        db.execute(
                            "INSERT INTO group_members(group_id, registration_id, participant_id) VALUES(?, ?, ?)",
                            (group_id, registration_id, participant),
                        )
                    offset += planned["size"]
                    for stage in planned["plan"]:
                        db.execute(
                            "INSERT INTO room_reservations(group_id, day, room, stage, start, end) VALUES(?, ?, ?, ?, ?, ?)",
                            (group_id, row["day"], stage["room"], stage["stage"], stage["start"], stage["end"]),
                        )
            db.execute("UPDATE registrations SET status = 'assigned' WHERE id = ?", (registration_id,))
            return {"registration": self._registration(db, registration_id)}

        return self._command(actor, role, key, "tee.confirm", registration_id, payload, apply, guest_token)

    def cancel(self, registration_id: str, guest_token: str, key: str) -> dict[str, Any]:
        payload = {"registrationId": registration_id}

        def apply(db: sqlite3.Connection) -> dict[str, Any]:
            row = self._guest(db, registration_id, guest_token)
            _, day, now, _ = self._event(db)
            if row["day"] < day or (row["checked_in_at"] is not None and (row["day"] != day or now < row["checked_in_at"])):
                raise ApiError(409, "outside_visit", "Choose the active visit day and time")
            if row["status"] not in {"registered", "checked-in", "assigned"}:
                raise ApiError(409, "cancel_unavailable", "This registration cannot be cancelled")
            starts = [item[0] for item in db.execute(
                "SELECT DISTINCT g.start FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.registration_id = ?",
                (registration_id,),
            )]
            if row["status"] == "assigned" and any(now >= start for start in starts):
                raise ApiError(409, "staff_assistance_required", "A started journey needs staff assistance")
            groups = [item[0] for item in db.execute("SELECT DISTINCT group_id FROM group_members WHERE registration_id = ?", (registration_id,))]
            db.execute("DELETE FROM group_members WHERE registration_id = ?", (registration_id,))
            for group_id in groups:
                size = db.execute("SELECT COUNT(*) FROM group_members WHERE group_id = ?", (group_id,)).fetchone()[0]
                if size:
                    db.execute("UPDATE groups SET size = ? WHERE id = ?", (size, group_id))
                else:
                    db.execute("DELETE FROM groups WHERE id = ?", (group_id,))
            db.execute(
                "UPDATE registrations SET status = 'cancelled', departed_at = CASE WHEN checked_in_at IS NULL THEN NULL ELSE ? END WHERE id = ?",
                (now, registration_id),
            )
            return {"registration": self._registration(db, registration_id)}

        return self._command(f"guest:{registration_id}", "guest", key, "registration.cancel", registration_id, payload, apply, guest_token)

    def stamp(self, staff_token: str, key: str, registration_id: str, participant_id: str, mission: str) -> dict[str, Any]:
        self._staff(staff_token)
        payload = {"registrationId": registration_id, "participantId": participant_id, "mission": mission}

        def apply(db: sqlite3.Connection) -> dict[str, Any]:
            registration = db.execute("SELECT * FROM registrations WHERE id = ?", (registration_id,)).fetchone()
            participant = db.execute(
                "SELECT * FROM participants WHERE id = ? AND registration_id = ?", (participant_id, registration_id)
            ).fetchone()
            _, day, minute, _ = self._event(db)
            if not registration or registration["day"] != day or (registration["checked_in_at"] or 0) > minute or not participant or mission not in MISSIONS or registration["status"] not in {"checked-in", "assigned"}:
                raise ApiError(409, "invalid_passport_action", "Passport action is not available")
            if MISSIONS.index(mission) >= 2 and registration["status"] != "assigned":
                raise ApiError(409, "tee_time_required", "Assign a tee time before golf activities")
            stamps = json.loads(participant["stamps_json"])
            prerequisites = {"Par 5": "Warm Up", "Longest Drive": "Par 5", "Nearest to the Pin": "Longest Drive"}
            required = prerequisites.get(mission)
            if required and required not in stamps:
                raise ApiError(409, "passport_sequence", "Complete the prior golf stage first")
            if mission not in stamps:
                stamps.append(mission)
                db.execute("UPDATE participants SET stamps_json = ? WHERE id = ?", (_json(stamps), participant_id))
            return {"registration": self._registration(db, registration_id)}

        return self._command("staff", "staff", key, "passport.stamp", participant_id, payload, apply)

    def checkout(self, staff_token: str, key: str, registration_id: str) -> dict[str, Any]:
        self._staff(staff_token)
        payload = {"registrationId": registration_id}

        def apply(db: sqlite3.Connection) -> dict[str, Any]:
            row = db.execute("SELECT * FROM registrations WHERE id = ?", (registration_id,)).fetchone()
            _, day, now, _ = self._event(db)
            if not row or row["day"] != day or (row["checked_in_at"] or 0) > now or row["status"] not in {"checked-in", "assigned"}:
                raise ApiError(409, "checkout_unavailable", "Registration is not currently checked in")
            unfinished = db.execute(
                "SELECT 1 FROM room_reservations rr JOIN group_members gm ON gm.group_id = rr.group_id "
                "WHERE gm.registration_id = ? AND rr.end > ? LIMIT 1",
                (registration_id, now),
            ).fetchone()
            if unfinished:
                raise ApiError(409, "journey_not_finished", "Journey is still scheduled; resolve it before checkout")
            db.execute("UPDATE registrations SET status = 'departed', departed_at = ? WHERE id = ?", (now, registration_id))
            return {"registration": self._registration(db, registration_id)}

        return self._command("staff", "staff", key, "registration.checkout", registration_id, payload, apply)

    def staff_operation(self, token: str, key: str, action: str, payload: dict) -> dict:
        self._staff(token)

        def apply(db):
            config, day, now, _ = self._event(db)
            registrations = [self._registration(db, r[0]) for r in db.execute("SELECT id FROM registrations ORDER BY rowid")]
            groups = {}
            for r in registrations:
                for group in r["groups"]:
                    groups[group["id"]] = {**group, "private": group["mode"] == "private",
                                           "socialConsent": group["mode"] == "social", "members": []}
            state = {"config": config, "nextId": len(registrations) + 1, "registrations": registrations,
                     "groups": list(groups.values()), "releasedAdvance": [
                         {"day": row[0], "windowStart": row[1]} for row in db.execute("SELECT day,start FROM released_windows")]}
            if action == "late-check-in" and not any(r["id"] == payload.get("id") and r["day"] == day for r in registrations):
                raise ApiError(409, "wrong_day", "Choose a registration for this event day")
            if action == "walk-in" and type(payload.get("splitConsent", False)) is not bool:
                raise ApiError(400, "invalid_consent", "Split consent must be a yes or no choice")
            try:
                process = subprocess.run([os.getenv("HP_NODE", "node"), str(Path(__file__).with_name("operations.mjs"))],
                    input=_json(dict(action=action, state=state, day=day, now=now, input=payload)),
                    text=True, capture_output=True, check=True, timeout=10)
            except (OSError, subprocess.SubprocessError):
                raise ApiError(503, "engine_unavailable", "Staff operations need a working Node runtime on the server")
            result = json.loads(process.stdout)
            if "error" in result:
                raise ApiError(409, "operation_unavailable", result["error"])
            value = result["value"]
            if action == "walk-in":
                r = value["registration"]
                guest_token = self._guest_token("staff", key)
                db.execute("INSERT INTO registrations(id,guest_token_hash,day,window_start,estimated_arrival,size,preference,source,"
                           "split_consent,credits,status,checked_in_at) VALUES (?,?,?,?,?,?,?,'walk-in',?,?,'checked-in',?)",
                           (r["id"], _hash(guest_token), day, r["windowStart"], now, r["size"], r["preference"],
                            int(r["splitConsent"]), r["credits"], now))
                db.executemany("INSERT INTO participants(id,registration_id,ordinal) VALUES (?,?,?)",
                               [(p["id"], r["id"], i) for i, p in enumerate(r["people"], 1)])
                return {"registration": self._registration(db, r["id"]), "wait": value["wait"], "guestToken": guest_token}
            if action == "release":
                db.execute("INSERT OR IGNORE INTO released_windows VALUES (?,?)", (day, value["windowStart"]))
            elif action == "no-shows":
                db.executemany("UPDATE registrations SET status='no-show' WHERE id=?", [(i,) for i in value["ids"]])
            elif action == "late-check-in":
                r = value["registration"]
                db.execute("INSERT OR IGNORE INTO moved_arrivals VALUES (?,?)", (r["id"], r["originalWindowStart"]))
                db.execute("UPDATE registrations SET window_start=?,estimated_arrival=NULL,status='checked-in',checked_in_at=? WHERE id=?",
                           (r["windowStart"], now, r["id"]))
            elif action == "settings":
                db.execute("UPDATE event_state SET config_json=?,current_minute=? WHERE id=1",
                           (_json(value["config"]), value["config"]["open"]))
            return value

        return self._command("staff", "staff", key, action, payload.get("id"), payload, apply)

    def guest_snapshot(self, registration_id: str, guest_token: str) -> dict[str, Any]:
        with closing(self._connect()) as db:
            db.execute("BEGIN")
            self._guest(db, registration_id, guest_token)
            config, day, now, revision = self._event(db)
            return {
                "clock": {"day": day, "minute": now},
                "revision": revision,
                "config": config,
                "registration": self._registration(db, registration_id),
            }

    def public_config(self) -> dict[str, Any]:
        with closing(self._connect()) as db:
            config, day, now, revision = self._event(db)
            return {"config": config, "clock": {"day": day, "minute": now}, "revision": revision}

    def staff_snapshot(self, staff_token: str) -> dict[str, Any]:
        self._staff(staff_token)
        with closing(self._connect()) as db:
            db.execute("BEGIN")
            config, day, now, revision = self._event(db)
            registrations = [self._registration(db, row[0]) for row in db.execute("SELECT id FROM registrations ORDER BY created_at, id")]
            groups = [dict(row) for row in db.execute("SELECT * FROM groups ORDER BY day, start, id")]
            reservations = [dict(row) for row in db.execute("SELECT * FROM room_reservations ORDER BY day, start, room")]
            audit = [dict(row) for row in db.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT 50")]
            return {
                "clock": {"day": day, "minute": now},
                "revision": revision,
                "config": config,
                "registrations": registrations,
                "groups": groups,
                "roomReservations": reservations,
                "released": [r[0] for r in db.execute("SELECT start FROM released_windows WHERE day=?", (day,))],
                "audit": audit,
            }

    def _registration(self, db: sqlite3.Connection, registration_id: str) -> dict[str, Any]:
        row = db.execute(
            "SELECT id, day, window_start, estimated_arrival, size, preference, source, split_consent, credits, status, checked_in_at, departed_at, created_at "
            "FROM registrations WHERE id = ?",
            (registration_id,),
        ).fetchone()
        if not row:
            raise ApiError(404, "registration_not_found", "Registration was not found")
        result = dict(row)
        result["windowStart"] = result.pop("window_start")
        result["estimatedArrival"] = result.pop("estimated_arrival")
        result["splitConsent"] = bool(result.pop("split_consent"))
        result["checkedInAt"] = result.pop("checked_in_at")
        result["departedAt"] = result.pop("departed_at")
        result["createdAt"] = result.pop("created_at")
        previous = db.execute("SELECT original_start FROM moved_arrivals WHERE registration_id=?", (registration_id,)).fetchone()
        if previous:
            result["originalWindowStart"] = previous[0]
        result["people"] = [
            {"id": item["id"], "stamps": json.loads(item["stamps_json"])}
            for item in db.execute("SELECT id, stamps_json FROM participants WHERE registration_id = ? ORDER BY ordinal", (registration_id,))
        ]
        result["groupIds"] = [
            item[0]
            for item in db.execute("SELECT DISTINCT group_id FROM group_members WHERE registration_id = ? ORDER BY group_id", (registration_id,))
        ]
        result["groups"] = []
        for group_id in result["groupIds"]:
            group = dict(db.execute("SELECT id, day, start, size, mode FROM groups WHERE id = ?", (group_id,)).fetchone())
            group["passports"] = [r[0] for r in db.execute(
                "SELECT participant_id FROM group_members WHERE group_id=? AND registration_id=? ORDER BY participant_id",
                (group_id, registration_id))]
            group["plan"] = [
                dict(item)
                for item in db.execute(
                    "SELECT stage, room, start, end FROM room_reservations WHERE group_id = ? ORDER BY start, room",
                    (group_id,),
                )
            ]
            result["groups"].append(group)
        for p in result["people"]:
            p["reward"] = bool(db.execute("SELECT 1 FROM rewards WHERE person=?", (p["id"],)).fetchone())
            p["entered"] = bool(db.execute("SELECT 1 FROM draw_entries WHERE person=?", (p["id"],)).fetchone())
        return result

    def display(self):
        with closing(self._connect()) as db:
            db.execute("BEGIN")
            return {**board(db), "revision": self._event(db)[3]}

    def _tee_options(
        self, db: sqlite3.Connection, registration: sqlite3.Row, include_later: bool = False
    ) -> list[dict[str, Any]]:
        config, day, now, _ = self._event(db)
        if registration["status"] != "checked-in" or registration["day"] != day or now < registration["checked_in_at"] or now >= config["close"]:
            return []
        earliest = _ceil_grid(max(now, registration["checked_in_at"] + config["orientation"]), config["grid"])
        modes = ["private", "social"] if registration["preference"] == "flexible" else [registration["preference"]]
        options: list[dict[str, Any]] = []
        latest = config["close"] if include_later else min(config["close"], now + config["waitTarget"] + 1)
        for start in range(earliest, latest, config["grid"]):
            for mode in modes:
                if mode == "social" and registration["size"] <= config["maxGroup"]:
                    for group in db.execute(
                        "SELECT id, size FROM groups WHERE day = ? AND start = ? AND mode = 'social' AND size + ? <= ? ORDER BY id",
                        (day, start, registration["size"], config["maxGroup"]),
                    ):
                        options.append(
                            {
                                "key": f"join:{group['id']}",
                                "mode": "social",
                                "start": start,
                                "wait": start - now,
                                "groupId": group["id"],
                                "open": config["maxGroup"] - group["size"],
                            }
                        )
                planned = self._build_groups(db, config, day, start, registration["size"])
                if planned:
                    options.append(
                        {
                            "key": f"new:{mode}:{start}",
                            "mode": mode,
                            "start": start,
                            "wait": start - now,
                            "open": 0 if mode == "private" else len(planned) * config["maxGroup"] - registration["size"],
                            "groups": planned,
                        }
                    )
        return options

    def _build_groups(
        self, db: sqlite3.Connection, config: dict[str, Any], day: str, start: int, party_size: int
    ) -> list[dict[str, Any]] | None:
        occupied = [dict(row) for row in db.execute("SELECT room, start, end FROM room_reservations WHERE day = ?", (day,))]
        groups: list[dict[str, Any]] = []
        remaining = party_size
        while remaining > 0:
            plan = self._plan_journey(config, start, occupied + [stage for group in groups for stage in group["plan"]])
            if not plan:
                return None
            size = min(remaining, config["maxGroup"])
            groups.append({"size": size, "plan": plan})
            remaining -= size
        return groups

    @staticmethod
    def _plan_journey(config: dict[str, Any], start: int, occupied: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
        time = start
        plan: list[dict[str, Any]] = []
        for stage in config["stages"]:
            end = time + stage["minutes"]
            if end > config["close"]:
                return None
            room = next(
                (
                    candidate
                    for candidate in stage["rooms"]
                    if not any(
                        item["room"] == candidate and item["start"] < end and time < item["end"]
                        for item in occupied + plan
                    )
                ),
                None,
            )
            if room is None:
                return None
            plan.append({"stage": stage["name"], "room": room, "start": time, "end": end})
            time = end + config["transition"]
        return plan
