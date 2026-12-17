# AGENTS.md — Hyde Park Community Hub

## Project scope

- Build the English-only Hyde Park Indoor Golf Lethbridge Community Hub.
- Preserve `main`; development is based on `v0.3-reservation-engine`.
- Use fictional data only. Do not launch public registration or provision paid services.
- Preserve the approved colours, Montserrat typography, mobile-first layout and brand lines in `DESIGN-SYSTEM.md`.

## Source of truth

- Read `DESIGN-SYSTEM.md`, `v03/DEVELOPMENT.md`, `v03/BACKEND-DESIGN.md`, current modules, tests and recent commits before changing behaviour.
- Executed tests and repository contents outrank prior status reports.
- Keep event hours, capacity, room allocation and activity durations configurable.

## Engineering rules

- The server is authoritative for shared reservations, permissions, timestamps and audit records.
- Every state-changing API command must be atomic and idempotent.
- Guests may access only their own opaque pass. Staff actions require explicit staff authorization.
- Private groups never accept strangers. Social matching and splitting require explicit consent.
- Room intervals are half-open: `[start, end)`. No overlaps are allowed for a room and event day.
- Never commit secrets, real customer information or generated local databases.
- Add or update tests for every meaningful behaviour change. Do not report a test as passed unless it was executed.

## Documentation and delivery

- Update `v03/DEVELOPMENT.md` at each verified milestone with commands, results, limitations and preview instructions.
- Keep `v03/BACKEND-DESIGN.md` aligned with implemented architecture.
- Do not merge to `main`. Use a development branch or pull request for review.
