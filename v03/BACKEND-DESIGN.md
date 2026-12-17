# Shared backend design — local transactional implementation

## Boundary
Keep the English forest-green demo and $28/hour messaging unchanged. The local browser state is not authoritative. Do not collect real PII or enable public registrations until a backend and staff authentication are verified.

## Implemented local architecture
- `backend/server.py` serves the Guest/Admin web apps and versioned JSON API from one origin.
- `backend/app.py` owns all reservation commands. Browsers never write reservation state directly.
- SQLite stores event state, registrations, hashed guest pass tokens, individual participants, groups, room intervals, idempotency results and immutable audit records.
- Every mutation uses `BEGIN IMMEDIATE`, recomputes authoritative availability and commits all changes or none. A database trigger rejects overlapping half-open room intervals.
- A temporary local staff bearer token is supplied by environment variable or generated on server start. Registration rows store SHA-256 bearer hashes. A random database-local HMAC key derives a repeatable pass for the same actor and creation command. This permits recovery after a lost response and staff-token rotation. The database and every backup require private storage. Guest snapshots contain only that party’s passport IDs.
- The demo clock is stored server-side and can be changed only with staff authorization. Audit timestamps come from SQLite UTC time.
- Local persistence uses `v03/community-hub.sqlite3` by default. Database, WAL and shared-memory files are ignored by Git.

## Future production model (provider not selected)
- Event/day, versioned configuration, arrival windows and room schedule.
- Registrations with party size, preference, split consent, source, check-in/departure timestamps; random opaque guest pass identifiers (hash stored server-side), participant IDs and individual passport stamps.
- Groups, members and room intervals. Use half-open intervals [start,end); database-enforced exclusion constraint per event day and room, including normal paid booking blocks when an integration is approved.
- Window quota ledger (advance/walk-in group credits and separate guest places); release event and cancellation/no-show audit. Check-in occupancy is a separate measure; approved building occupancy and non-guest counts remain unconfirmed.
- Immutable action audit (actor, UTC time, event-local day, action, target and consent). Store no secrets in the repo. Production timestamps come from server, not demo controls.

## Atomic command contract
For register, check-in, assign tee time, cancel, mark no-show, release credits, stamp, checkout:
1. Authenticate user and derive actor/role server-side; guest scope is only their own pass. Staff must have event-specific authorization. Reject unknown action/fields.
2. Begin transaction; lock event-day record (simple initial strategy). Check actor-scoped idempotency key and normalized payload hash before processing; return previous result on exact retry, reject reused key with different payload.
3. Load authoritative configuration, usage, registrations and occupied room intervals. Validate current state, trusted clock and permissions. Recompute all journey stages rather than trusting client times or room numbers. A flexible party must explicitly choose social/private at confirmation; staff records guest confirmation.
4. Reserve every stage and membership, or none. Enforce unique participant membership, group capacity, private-group rules and non-overlapping room intervals at database level. Advance credits are not reusable solely because a party checked out.
5. Append audit entry, update revision and idempotency result, commit; then publish minimal event update. On conflict, refresh options and return a clear retryable error. No email or other external side effect inside transaction; use an outbox with dedupe.
6. Guest responses include only their own pass and anonymized tee options; staff responses are limited to their event. Reconnect/refetch after dropped updates.

## Test gate before any live registration
- Two devices attempting the same last credit / last tee slot: exactly one succeeds; conflicting request leaves no partial room booking.
- Retry after a lost response: same idempotency key cannot produce duplicate registrations; mismatched payload rejected.
- Cross-pass read/write and unauthorized admin calls denied; stale room options return refreshed options.
- Private group cannot be joined, split requires consent, day boundaries and closing time enforced; cancellation and quota release atomic.
- Staff can verify individual stamps and check out party; departure history preserved. Confirm actual attendance/occupancy policy, including non-registered guests and staff.
- Backup/restore, retention, privacy notice, staff training and device rehearsal. No real PII in development fixtures.

## Current local API boundaries
- Local public endpoints serve health, event configuration, advance registration and a fictional event display. The display contains scores, passport aliases, opt-in winners and announcements.
- The guest bearer authorizes that party’s snapshot, check-in, tee selection, cancellation and opt-in draw entries. The kiosk performs the same scoped check-in and clears the code.
- A staff bearer authorizes the shared snapshot, demo clock, check-in, later tee options, stamps, checkout, walk-ins, late arrivals, quota release, no-show review, configuration and event station actions.
- Guest tee choices are limited to the configured wait target; staff can view later feasible choices after confirming expectations with the guest.
- Registration quotas and room schedules are shared across browser sessions. No browser-local state is authoritative.

## Reservation and station implementation

The SQLite service evaluates registration, tee, cancellation and attendance commands in a single write transaction. The browser submits party choices and an option key. The server recomputes feasible journeys against the shared room schedule. The original transaction prototype remains an executable model for serialized commands, scoped replay and rollback.

For a walk-in, quota release, late arrival, no-show review or applied settings, the service translates the current database rows into the existing JavaScript event model. It invokes the local Node worker with JSON on stdin while holding the write transaction, validates the decision, and persists the changes. Failure or timeout rolls the command back. This design targets a single local event server. The worker startup and serialized writes need load testing before selecting a production architecture.

Scores require the matching verified challenge. Higher drives and lower pin distances win. API and database distances use yards. The staff score form accepts drives in yards and pin distances in inches, converting to yards at submission. Both guest and TV rankings convert pin distances back to inches. A unique row per passport prevents duplicate rewards, entries and winners. The demo allows one fictional reward after six stamps and a draw among opted-in attendees. These are rehearsal assumptions. SQLite records successful commands with database UTC, event day/minute, role, target and consent fields. Update and delete triggers protect audit rows from application changes.

Configuration, registrations, pass hashes, schedules and stamps from the previous local database remain usable. The schema adds tables and indexes on startup. The new action-and-target replay fingerprint intentionally rejects pre-upgrade idempotency keys. Use a saved pass to check a historical command’s result before initiating a new command.

## Decisions pending before production
Database/hosting provider, approved operating budget, production domain, staff identity provider, retention policy, integration with existing paid booking and access-control systems. No paid service or public deployment authorized in this sprint.
