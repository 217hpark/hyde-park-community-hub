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

## Development checkpoint — 2026-12-17
- Engine input validation improved; event.mjs provides local immutable registration/check-in/tee-time state, private/social matching, split consent, per-window advance/walk-in group credits and guest quota, cancellation/no-show release, individual passports.
- Separate guest.html and admin.html load demo.mjs and demo.css. Both read the same localStorage key on the same browser origin. Admin is not authenticated; the demo uses generated IDs, no personal details.
- From a local checkout of this branch, run `python3 -m http.server 8000` in the repository root and open `http://localhost:8000/v03/guest.html` and `http://localhost:8000/v03/admin.html`. Use the simulated day/time selector and generated registrations. Use the reset button to clear demo data. Do not treat GitHub blob links as a deployed website.
- Tests: `node v03/engine.test.mjs` and `node v03/event.test.mjs`. During this checkpoint the exact source and test assertions ran in a JavaScript isolate (41 assertions passed), and 11 additional UI integration assertions passed with mock DOM/FormData/localStorage. Node CLI and real-browser visual/device testing are not yet verified.
- Current sample hours: 11 AM–7 PM, arrival windows 11–1, 1–3, 3–5; grid 15 min, orientation 10 min, target wait 30 min. These are unapproved demo assumptions. Four advance and two walk-in group credits result from rounding six total credits; this is not an exact 80/20 split. A private solo consumes one group credit. Social matching does not increase advance quota yet. Large parties split only with consent and currently require simultaneous feasible journeys; consecutive split option is not implemented.
- Next: editable admin operations settings + burst wait and carryover simulation, attendance cap/queue policies, arrival estimates, late arrivals, allocation release, and real browser testing. Separate Longest Drive and Nearest to the Pin stamps are supported; both activities currently share a 30-minute room booking.
- Known limits: localStorage is not an atomic shared database and is unsafe for production bookings across users/devices; no real auth, email, QR, public launch, payments, capacity guarantees, live occupancy or booking-system integration. Staff stamps are demo-only and do not enforce physical stage timing. Waiting estimate is each party's earliest feasible start, not a simultaneous queue forecast. The clock can be moved for demonstrations; it is not a trusted server clock.
