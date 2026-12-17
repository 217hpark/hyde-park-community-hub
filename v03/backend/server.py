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


class CommunityHubHandler(SimpleHTTPRequestHandler):
    service: ReservationService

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
                elif action == "cancel":
                    self._fields(payload, set())
                    result = self.service.cancel(registration_id, token or "", key)
                else:
                    raise ApiError(404, "route_not_found", "API route was not found")
                return self._send(HTTPStatus.OK, result)
            if len(parts) == 6 and parts[:3] == ["api", "v1", "staff"] and parts[3] == "registrations":
                registration_id, action = parts[4], parts[5]
                token = self._bearer() or ""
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
        print(f"{self.address_string()} - {format % args}")

    def _body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length > 65536:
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
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8080, type=int)
    parser.add_argument("--database", default=str(Path(__file__).resolve().parents[1] / "community-hub.sqlite3"))
    args = parser.parse_args()
    staff_token = os.environ.get("HP_DEMO_STAFF_TOKEN") or secrets.token_urlsafe(18)
    CommunityHubHandler.service = ReservationService(args.database, staff_token)
    print(f"Local staff token: {staff_token}")
    print(f"Guest: http://{args.host}:{args.port}/v03/guest.html")
    print(f"Admin: http://{args.host}:{args.port}/v03/admin.html")
    ThreadingHTTPServer((args.host, args.port), CommunityHubHandler).serve_forever()


if __name__ == "__main__":
    main()
