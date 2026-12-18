// The database layout, applied once in order on the first request after a deploy. Never edit a migration that
// has run: add a new one.
// One user only (Aboubakr), so there are no user ids. Budget data is one row per transaction, per profile setting
// and per message waiting for review; each change gets the next revision number, which is what devices sync by.
export const MIGRATIONS = [
  {
    id: 1,
    sql: [
      `CREATE TABLE app_user (
        id int PRIMARY KEY CHECK (id = 1),
        pin_hash text NOT NULL,
        pin_changed_at timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now()
      )`,
      // A phone or browser he has signed in on. The session token is stored hashed.
      `CREATE TABLE device (
        id text PRIMARY KEY,
        name text NOT NULL,
        token_hash text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_seen timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        pin_fails int NOT NULL DEFAULT 0,
        locked_until timestamptz,
        revoked_at timestamptz
      )`,
      // Codes and tokens, hashed: 'join' (add a device, 15 minutes, once), 'recovery' (lost phone or PIN),
      // 'link' (the iPhone shortcut: can only add messages, never read).
      `CREATE TABLE secret (
        id text PRIMARY KEY,
        kind text NOT NULL,
        hash text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz,
        used_at timestamptz,
        revoked_at timestamptz,
        last_used_at timestamptz,
        uses int NOT NULL DEFAULT 0,
        fails int NOT NULL DEFAULT 0
      )`,
      // Rate limits: one row per attempt, old rows cleared as they age.
      `CREATE TABLE attempt (key text NOT NULL, at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX attempt_key_at ON attempt (key, at)`,
      `CREATE SEQUENCE rev_seq`,
      // kind: 'txn' | 'pf' (one profile setting) | 'inbox' (an SMS waiting for review). Deleted rows stay as
      // tombstones so every device learns about the deletion.
      `CREATE TABLE item (
        kind text NOT NULL,
        id text NOT NULL,
        data jsonb,
        deleted boolean NOT NULL DEFAULT false,
        mtime timestamptz NOT NULL,
        rev bigint NOT NULL,
        PRIMARY KEY (kind, id)
      )`,
      `CREATE INDEX item_rev ON item (rev)`,
      // Messages from the iPhone: a fingerprint and the outcome only, never the text of ignored messages.
      `CREATE TABLE ingest_log (fp text NOT NULL, at timestamptz NOT NULL DEFAULT now(), result text NOT NULL)`,
      `CREATE INDEX ingest_log_fp ON ingest_log (fp, at)`,
    ],
  },
];
