from __future__ import annotations

import argparse
import json
import os
import secrets
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from .app import ApiError, ReservationService
from .activities import activity_command


class CommunityHubHandler(SimpleHTTPRequestHandler):
    service: ReservationService
    assets = {"/v03/" + name for name in ("guest.html", "admin.html", "kiosk.html", "display.html", "demo.css",
                                           "Montserrat.ttf", "Montserrat-OFL.txt", "shared-demo.mjs", "staff-operations.mjs", "event-views.mjs",
                                           "engine.mjs", "event.mjs", "planner.mjs", "attendance.mjs")}

    def parse_request(self):
        if not super().parse_request():
            return False
        port = self.server.server_port
        allowed = {f"127.0.0.1:{port}", f"localhost:{port}"}
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if host not in allowed or (origin is not None and origin != "http://" + host):
            self.send_error(403, "Use the local preview address")
            return False
        return True

    def send_head(self):
        if urlparse(self.path).path not in self.assets:
            self.send_error(404, "Resource unavailable")
            return None
        return super().send_head()

    def __init__(self, *args, directory: str | None = None, **kwargs):
        root = str(Path(__file__).resolve().parents[2])
        super().__init__(*args, directory=directory or root, **kwargs)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'")
        super().end_headers()

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        try:
            if path == "/api/v1/health":
                return self._send(HTTPStatus.OK, {"ok": True, "service": "hyde-park-community-hub"})
            if path == "/api/v1/config":
                return self._send(HTTPStatus.OK, self.service.public_config())
            if path == "/api/v1/display":
                return self._send(200, self.service.display())
            if path == "/api/v1/staff/snapshot":
                return self._send(HTTPStatus.OK, self.service.staff_snapshot(self._bearer()))
            parts = [part for part in path.split("/") if part]
            if len(parts) == 5 and parts[:3] == ["api", "v1", "registrations"] and parts[4] == "snapshot":
                return self._send(HTTPStatus.OK, self.service.guest_snapshot(parts[3], self._bearer() or ""))
            if len(parts) == 5 and parts[:3] == ["api", "v1", "registrations"] and parts[4] == "tee-options":
                token = self._bearer()
                if self.headers.get("X-Staff-Request") == "1":
                    result = self.service.tee_options(parts[3], staff_token=token)
                else:
                    result = self.service.tee_options(parts[3], guest_token=token)
                return self._send(HTTPStatus.OK, {"options": result})
            if path.startswith("/api/"):
                raise ApiError(404, "route_not_found", "API route was not found")
            if path.endswith((".sqlite3", ".sqlite3-wal", ".sqlite3-shm")):
                raise ApiError(404, "route_not_found", "Resource was not found")
            return super().do_GET()
        except ApiError as error:
            self._send_error(error)
        except Exception:
            self._send(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": {"code": "internal_error", "message": "Unexpected server error"}})

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            payload = self._body()
            key = self.headers.get("Idempotency-Key", "")
            fields = {
                "walk-in": {"size", "preference", "splitConsent"}, "late-check-in": {"id"},
                "release": {"windowStart"}, "no-shows": set(),
                "settings": {"open", "close", "roomCounts", "stageMinutes", "orientation", "waitTarget",
                             "transition", "utilization", "advanceShare", "guestLimit"},
            }
            operation = path.removeprefix("/api/v1/staff/")
            event_fields = {"score": {"person", "activity", "distance"}, "reward": {"person"},
                            "draw": set(), "announce": {"message"}}
            if path.startswith("/api/v1/staff/") and operation in event_fields:
                self._fields(payload, event_fields[operation])
                return self._send(200, activity_command(self.service, self._bearer(), operation, key, payload))
            if path.startswith("/api/v1/staff/") and operation in fields:
                self._fields(payload, fields[operation])
                return self._send(200, self.service.staff_operation(self._bearer(), key, operation, payload))
            if path == "/api/v1/registrations":
                self._fields(payload, {"day", "windowStart", "estimatedArrival", "size", "preference", "splitConsent"})
                result = self.service.register(self.headers.get("X-Client-ID", ""), key, payload)
                return self._send(HTTPStatus.CREATED, result)
            if path == "/api/v1/staff/clock":
                self._fields(payload, {"day", "minute"})
                result = self.service.set_clock(self._bearer() or "", key, payload.get("day"), payload.get("minute"))
                return self._send(HTTPStatus.OK, result)
            parts = [part for part in path.split("/") if part]
            if len(parts) == 5 and parts[:3] == ["api", "v1", "registrations"]:
                registration_id, action = parts[3], parts[4]
                token = self._bearer()
                staff = self.headers.get("X-Staff-Request") == "1"
                if action == "check-in":
                    self._fields(payload, set())
                    result = self.service.check_in(
                        registration_id,
                        None if staff else token,
                        key,
                        staff_token=token if staff else None,
                    )
                elif action == "tee":
                    self._fields(payload, {"optionKey"})
                    result = self.service.confirm_tee(
                        registration_id,
                        payload.get("optionKey", ""),
                        key,
                        guest_token=None if staff else token,
                        staff_token=token if staff else None,
                    )
                elif action == "enter-draw":
                    self._fields(payload, {"person"})
                    result = activity_command(self.service, token, action, key, payload, registration_id)
                elif action == "cancel":
                    self._fields(payload, set())
                    result = self.service.cancel(registration_id, token or "", key)
                else:
                    raise ApiError(404, "route_not_found", "API route was not found")
                return self._send(HTTPStatus.OK, result)
            if len(parts) == 6 and parts[:3] == ["api", "v1", "staff"] and parts[3] == "registrations":
                registration_id, action = parts[4], parts[5]
                token = self._bearer() or ""
                self.service._staff(token)
                if action == "check-in":
                    self._fields(payload, set())
                    result = self.service.check_in(registration_id, None, key, staff_token=token)
                elif action == "stamp":
                    self._fields(payload, {"participantId", "mission"})
                    result = self.service.stamp(token, key, registration_id, payload.get("participantId", ""), payload.get("mission", ""))
                elif action == "checkout":
                    self._fields(payload, set())
                    result = self.service.checkout(token, key, registration_id)
                else:
                    raise ApiError(404, "route_not_found", "API route was not found")
                return self._send(HTTPStatus.OK, result)
            raise ApiError(404, "route_not_found", "API route was not found")
        except ApiError as error:
            self._send_error(error)
        except json.JSONDecodeError:
            self._send(HTTPStatus.BAD_REQUEST, {"error": {"code": "invalid_json", "message": "Request body must be valid JSON"}})
        except Exception:
            self._send(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": {"code": "internal_error", "message": "Unexpected server error"}})

    def log_message(self, format: str, *args) -> None:
        # Keep guest credentials and query strings out of request logs.
        pass

    def _body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if not 0 <= length <= 65536:
            raise ApiError(413, "payload_too_large", "Request body is too large")
        raw = self.rfile.read(length)
        value = json.loads(raw or b"{}")
        if not isinstance(value, dict):
            raise ApiError(400, "invalid_payload", "Request body must be a JSON object")
        return value

    def _bearer(self) -> str | None:
        authorization = self.headers.get("Authorization", "")
        return authorization[7:] if authorization.startswith("Bearer ") else None

    @staticmethod
    def _fields(payload: dict, allowed: set[str]) -> None:
        unknown = set(payload) - allowed
        if unknown:
            raise ApiError(400, "unknown_fields", "Unknown request fields: " + ", ".join(sorted(unknown)))

    def _send_error(self, error: ApiError) -> None:
        self._send(error.status, {"error": {"code": error.code, "message": error.message}})

    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    parser = argparse.ArgumentParser(description="Hyde Park Community Hub local transactional demo")
    parser.add_argument("--host", default="127.0.0.1", choices=["127.0.0.1", "localhost"])
    parser.add_argument("--port", default=8080, type=int)
    parser.add_argument("--database", default=str(Path(__file__).resolve().parents[1] / "community-hub.sqlite3"))
    args = parser.parse_args()
    os.umask(0o077)
    staff_token = os.environ.get("HP_DEMO_STAFF_TOKEN") or secrets.token_urlsafe(18)
    CommunityHubHandler.service = ReservationService(args.database, staff_token)
    if not os.environ.get("HP_DEMO_STAFF_TOKEN"):
        print(f"Local staff token: {staff_token}")
    print(f"Guest: http://{args.host}:{args.port}/v03/guest.html")
    print(f"Admin: http://{args.host}:{args.port}/v03/admin.html")
    ThreadingHTTPServer((args.host, args.port), CommunityHubHandler).serve_forever()


if __name__ == "__main__":
    main()
