PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS released_windows (
  day TEXT NOT NULL, start INTEGER NOT NULL, PRIMARY KEY(day, start)
);

CREATE TABLE IF NOT EXISTS event_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config_json TEXT NOT NULL,
  current_day TEXT NOT NULL,
  current_minute INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS registrations (
  id TEXT PRIMARY KEY,
  guest_token_hash TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  estimated_arrival INTEGER,
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 8),
  preference TEXT NOT NULL CHECK (preference IN ('private', 'social', 'flexible')),
  source TEXT NOT NULL CHECK (source IN ('advance', 'walk-in')),
  split_consent INTEGER NOT NULL CHECK (split_consent IN (0, 1)),
  credits INTEGER NOT NULL CHECK (credits > 0),
  status TEXT NOT NULL CHECK (status IN ('registered', 'checked-in', 'assigned', 'cancelled', 'no-show', 'departed')),
  checked_in_at INTEGER,
  departed_at INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS moved_arrivals (
  registration_id TEXT PRIMARY KEY REFERENCES registrations(id), original_start INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  stamps_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE (registration_id, ordinal)
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  start INTEGER NOT NULL,
  size INTEGER NOT NULL CHECK (size > 0),
  mode TEXT NOT NULL CHECK (mode IN ('private', 'social')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  registration_id TEXT NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, participant_id)
);

CREATE TABLE IF NOT EXISTS room_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  room INTEGER NOT NULL,
  stage TEXT NOT NULL,
  start INTEGER NOT NULL,
  end INTEGER NOT NULL CHECK (end > start)
);

CREATE INDEX IF NOT EXISTS room_reservations_lookup
ON room_reservations(day, room, start, end);

CREATE UNIQUE INDEX IF NOT EXISTS participant_one_group ON group_members(participant_id);
CREATE TABLE IF NOT EXISTS service_keys (purpose TEXT PRIMARY KEY, value BLOB NOT NULL);

CREATE TABLE IF NOT EXISTS scores (
  person TEXT REFERENCES participants(id), activity TEXT, distance REAL NOT NULL CHECK(distance >= 0),
  PRIMARY KEY(person, activity)
);
CREATE TABLE IF NOT EXISTS rewards (
  person TEXT PRIMARY KEY REFERENCES participants(id), issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS draw_entries (person TEXT PRIMARY KEY REFERENCES participants(id));
CREATE TABLE IF NOT EXISTS draw_winners (
  number INTEGER PRIMARY KEY, person TEXT UNIQUE REFERENCES draw_entries(person), drawn_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS announcements (id INTEGER PRIMARY KEY, message TEXT NOT NULL);

CREATE TRIGGER IF NOT EXISTS room_reservations_no_overlap
BEFORE INSERT ON room_reservations
WHEN EXISTS (
  SELECT 1 FROM room_reservations existing
  WHERE existing.day = NEW.day
    AND existing.room = NEW.room
    AND existing.start < NEW.end
    AND NEW.start < existing.end
)
BEGIN
  SELECT RAISE(ABORT, 'room reservation overlap');
END;

CREATE TRIGGER IF NOT EXISTS room_reservations_no_overlap_update
BEFORE UPDATE OF day, room, start, end ON room_reservations
WHEN EXISTS (
  SELECT 1 FROM room_reservations existing
  WHERE existing.id != OLD.id AND existing.day = NEW.day AND existing.room = NEW.room
    AND existing.start < NEW.end AND NEW.start < existing.end
)
BEGIN SELECT RAISE(ABORT, 'room reservation overlap'); END;

CREATE TABLE IF NOT EXISTS idempotency (
  actor TEXT NOT NULL,
  command_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (actor, command_key)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TRIGGER IF NOT EXISTS audit_log_keep_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_keep_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
