# Hyde Park Community Hub

## Public meeting demo

[Open the public Community Hub](https://hyde-park-lethbridge-community-demo.illeststudio.chatgpt.site) or [go straight to the leaderboard](https://hyde-park-lethbridge-community-demo.illeststudio.chatgpt.site/#leaderboard). The ten linked views use the fictional opening group. A visitor can explore passports, room assignments, standings, rewards and the staff walkthrough without signing in. This is a read-only snapshot.

To reproduce the static bundle, run `python3 -m v03.backend.export_meeting /path/to/empty-directory` from this repository with Node on PATH (or `HP_NODE` set). The exporter creates a fresh temporary fixture and writes HTML, navigation, styles, Montserrat and its licence. The local interactive rehearsal below remains a separate service.

## Meeting walkthrough

Start the populated meeting demo in its own terminal. It uses a fresh temporary SQLite database and three fictional golfers. The existing reservation database stays available on its original port.

```sh
python3 -m v03.backend.meeting --port 8082
```

Open the [event hub](http://127.0.0.1:8082/v03/guest.html#home), [leaderboard](http://127.0.0.1:8082/v03/guest.html#leaderboard), [passport](http://127.0.0.1:8082/v03/guest.html#passport), or [rewards and draw](http://127.0.0.1:8082/v03/guest.html#rewards). The home shows current leaders and announcements. The standings use yards for Longest Drive and inches for Nearest to the Pin. A guest can explore a labelled sample passport before reserving. After registration, the passport route shows that party’s individual stamps and reward progress. Existing passes use their original browser and preview port.

The [staff station](http://127.0.0.1:8082/v03/admin.html#station) uses the temporary staff credential. A verified score updates both the guest leaderboard and the [live display](http://127.0.0.1:8082/v03/display.html). The meeting fixture runs genuine booking, stamp, score, award and draw commands. The opening scores are 248.5 yards and 9 inches. Stop with Control-C to discard this rehearsal.

## Restricted event preview

Use the `v0.3-reservation-engine` branch, Python 3.11+ with SQLite, and Node 20+ on PATH. The server runs locally with fictional guests. All four pages use the same database. The demo needs no cloud account or runtime package installation.

```sh
python3 -m v03.backend.server --port 8080
```

The terminal prints a temporary staff token. Keep it in that terminal and enter it only on the Admin page. If your default Node executable is unavailable, set `HP_NODE` to the path of a working Node executable before starting the server. Use `--database /path/to/demo.sqlite3` to select a fixture. The default database is `v03/community-hub.sqlite3`.

| Screen | Local address | Try it |
| --- | --- | --- |
| Guest | [Open Guest](http://127.0.0.1:8080/v03/guest.html) | Choose an arrival window and playing preference, then open the private pass code. |
| Kiosk | [Open Kiosk](http://127.0.0.1:8080/v03/kiosk.html) | Enter the code during the arrival window. The code clears after check-in. |
| Admin | [Open Admin](http://127.0.0.1:8080/v03/admin.html) | Set the simulated event time, admit walk-ins, stamp passports and check parties out. |
| Display | [Open Display](http://127.0.0.1:8080/v03/display.html) | Watch fictional scores, prize winners and announcements. |

Use separate browser profiles for independent guests. The Guest page offers tee times after check-in. Keep a private room or explicitly choose a social start. Watch the room schedule update on Admin. A party of five to eight must authorize a split before two parallel journeys can be assigned. Have staff confirm the final activity, issue any earned reward and advance the clock beyond the scheduled end before checking out.

The demo starts on January 16 at 11 AM on its simulated clock. Station actions use that clock for event decisions and database UTC time for the audit trail. Operating hours, room counts, stage lengths and wait targets are editable under **Capacity settings and scenario planner** before the first reservation or release. Use a fresh database path for a new rehearsal.

### A second physical device

The server binds to loopback. A device with an authorized private SSH connection to the host can forward the same loopback port. Run the following on that device with an existing SSH account, then open the same local addresses there. Each device needs its own tunnel. Keep both ends at port 8080 for the preview Host check.

```sh
ssh -N -L 127.0.0.1:8080:127.0.0.1:8080 YOUR_ACCOUNT@YOUR_PREVIEW_HOST
```

No public host, tunnel service or registration launch is required. A guest pass code transfers one party between devices. Closing the pass on a device leaves the reservation in the database.

### Backup and restore a rehearsal

Keep the database and backups private. A backup contains pass-verification material and event records. With the SQLite CLI installed, use a fresh, private backup path. Its online backup API takes a consistent snapshot with the server running.

```sh
umask 077
sqlite3 v03/community-hub.sqlite3 ".backup /tmp/hyde-rehearsal-backup.sqlite3"
sqlite3 /tmp/hyde-rehearsal-backup.sqlite3 "PRAGMA integrity_check;"
```

Expect `ok`. Stop the preview, copy that backup to a **new** database path, then start the server with `--database` pointing to the copy. Existing guest pass codes still work. The server prints a new staff token unless one has already been configured through `HP_DEMO_STAFF_TOKEN`. Stop the server with Control-C after rehearsal.

## Verification

```sh
python3 -W error::ResourceWarning -m unittest discover -s v03/backend -v
node --test v03/*.test.mjs
node v03/e2e/preview.mjs
```

The last command requires local Playwright and Chromium. It starts a temporary loopback server and a fresh database, uses isolated browser contexts, and removes its test database on exit. Use `HP_PLAYWRIGHT` for an existing Playwright ESM entry point, `HP_CHROME` for a browser executable, and `HP_AXE` for an installed `axe-core/axe.min.js` to run WCAG checks. Optional `HP_SCREEN_DIR` saves only the initial guest and staff screens to an existing directory. Keep runtime and test credentials out of shell history, screenshots and commits.

See [development results](v03/DEVELOPMENT.md) and the [backend design](v03/BACKEND-DESIGN.md) for the tested scope and release decisions.
