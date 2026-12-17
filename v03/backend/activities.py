import math
import secrets


def board(db):
    scores = db.execute("SELECT person,activity,distance FROM scores ORDER BY activity, "
                        "CASE activity WHEN 'Longest Drive' THEN -distance ELSE distance END,person")
    return {"scores": [dict(row) for row in scores],
            "announcements": [r[0] for r in db.execute("SELECT message FROM announcements ORDER BY id DESC LIMIT 8")],
            "winners": [r[0] for r in db.execute("SELECT person FROM draw_winners ORDER BY number")]}


def activity_command(service, token, action, key, payload, registration_id=None):
    from .app import ApiError, MISSIONS
    if action == "enter-draw":
        role, actor = "guest", f"guest:{registration_id}"
    else:
        service._staff(token)
        role, actor = "staff", "staff"

    def apply(db):
        if action == "announce":
            message = payload.get("message")
            if not isinstance(message, str) or not 1 <= len(message.strip()) <= 160:
                raise ApiError(400, "invalid_message", "Enter an announcement of 1–160 characters")
            db.execute("INSERT INTO announcements(message) VALUES(?)", (message.strip(),))
            return {"posted": True}
        if action == "draw":
            eligible = [r[0] for r in db.execute(
                "SELECT e.person FROM draw_entries e JOIN participants p ON p.id=e.person "
                "JOIN registrations r ON r.id=p.registration_id WHERE r.status IN ('checked-in','assigned','departed') "
                "EXCEPT SELECT person FROM draw_winners")]
            if not eligible:
                raise ApiError(409, "no_entries", "No eligible entries remain")
            winner = secrets.choice(eligible)
            db.execute("INSERT INTO draw_winners(person) VALUES(?)", (winner,))
            return {"winner": winner}
        person = payload.get("person")
        if not isinstance(person, str):
            raise ApiError(400, "invalid_participant", "Choose a passport")
        row = db.execute("SELECT registration_id FROM participants WHERE id=?", (person,)).fetchone()
        if not row or (role == "guest" and row[0] != registration_id):
            raise ApiError(403, "invalid_participant", "Choose a participant on this pass")
        r = service._registration(db, row[0])
        if r["status"] not in ("checked-in", "assigned", "departed"):
            raise ApiError(409, "attendance_required", "Check in before using the event station")
        stamps = next(p["stamps"] for p in r["people"] if p["id"] == person)
        if action == "enter-draw":
            db.execute("INSERT OR IGNORE INTO draw_entries VALUES(?)", (person,))
        elif action == "reward":
            if set(stamps) != set(MISSIONS):
                raise ApiError(409, "incomplete_pass", "Complete all six passport stamps first")
            if not db.execute("INSERT OR IGNORE INTO rewards(person) VALUES(?)", (person,)).rowcount:
                raise ApiError(409, "issued", "Reward already issued")
        elif action == "score":
            activity, distance = payload.get("activity"), payload.get("distance")
            if activity not in ("Longest Drive", "Nearest to the Pin") or activity not in stamps:
                raise ApiError(409, "challenge_required", "Verify the challenge stamp before recording a score")
            if type(distance) not in (int, float) or not 0 <= distance <= 10000 or not math.isfinite(distance):
                raise ApiError(400, "invalid_distance", "Enter a distance between 0 and 10,000")
            db.execute("INSERT INTO scores VALUES(?,?,?) ON CONFLICT(person,activity) DO UPDATE SET distance="
                       "CASE excluded.activity WHEN 'Longest Drive' THEN MAX(distance,excluded.distance) "
                       "ELSE MIN(distance,excluded.distance) END", (person, activity, distance))
        return {"person": person}

    return service._command(actor, role, key, action, payload.get("person"), payload, apply,
                            token if role == "guest" else None)
