# V0.3 — Reservation-first Community Hub
Status: development branch, demo only. Do not collect real customer information.
## Confirmed direction
English UI; forest green design; $28 per private room/hour, 24/7, eight private rooms, 15-minute booking flexibility (no $7 promotion). Complimentary Grand Opening Jan 16–17 2027. Two-hour arrival windows, optional arrival estimate, actual tee time only after check-in. Private solo or group play must remain private; social matching only with explicit consent. Parties 1–8, split only with permission. Separate guest and admin interfaces.
## Configurable assumptions
Warm-up 15 min, Par 5 30 min, combined challenges 30 min, 5 min transitions; rooms 2/4/2; 80% utilization and 80% advance allocation (integer rounding). These are planning defaults, not approved limits. Verify hours, staffing, safe occupancy, paid bookings, room turnover, course settings and prize rules at team meeting.
## Implementation sequence
1. Deterministic capacity and room-time planning engine with tests.
2. Guest arrival registration and check-in, live tee sheet, group consent, individual passports; admin schedule and operations calculator.
3. Secure shared backend: atomic all-stage booking, arrival group capacity holds, separate guest count and occupancy caps, idempotency, cancellation and no-show release, role-based access, consent audit, private pass tokens.
4. Staff verification, scores, prize draw audit, rewards, news, exports, reminders, offline fallback and rehearsals.
## Acceptance
No overlapping room reservations; no forced social matching; no exact tee time before check-in; no booking past closing; carryover across arrival windows; private groups consume full group capacity; no real PII in public repo or local demo. GitHub Pages is static and does not provide authentication or shared data. Existing main branch remains unchanged.
