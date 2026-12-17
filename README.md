# Hyde Park Community Hub

English-only development demo for Hyde Park Indoor Golf Lethbridge. The current work is on `v0.3-reservation-engine`; `main` remains the earlier static prototype.

## Run the shared local demo

Python 3.11+ is required. No external service or package installation is needed.

```bash
HP_DEMO_STAFF_TOKEN=choose-a-local-fictional-token \
python3 -m v03.backend.server --port 8080
```

Open:

- Guest: `http://127.0.0.1:8080/v03/guest.html`
- Admin/check-in: `http://127.0.0.1:8080/v03/admin.html`

Enter the temporary staff token in the Admin interface. The token is held in `sessionStorage`; guest passes use opaque local tokens. The SQLite database is local and ignored by Git.

## Test

```bash
python3 -W error::ResourceWarning -m unittest v03.backend.test_app -v
node v03/engine.test.mjs
node v03/event.test.mjs
node v03/planner.test.mjs
node v03/admission.test.mjs
node v03/attendance.test.mjs
node v03/staff.test.mjs
node v03/transaction.test.mjs
```

See `v03/DEVELOPMENT.md` for verified results and current limitations.
