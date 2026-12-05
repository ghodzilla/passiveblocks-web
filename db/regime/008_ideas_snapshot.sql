-- Ideas snapshots for /private/ideas.
-- Apply it yourself, after 007, with the direct regime_owner URL (the
-- hostname does not contain -pooler). Do not apply it as part of a deploy.
-- The app does not run this file.
--
-- The page reads the newest row through REGIME_DATABASE_URL (the pooled
-- Neon connection). It does not write. Put the payload in the database.
-- Do not commit a filled payload to the repo.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS ideas_snapshot (
  id serial PRIMARY KEY,
  as_of timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL,
  CONSTRAINT ideas_snapshot_payload_object CHECK (jsonb_typeof(payload) = 'object')
);

CREATE INDEX IF NOT EXISTS ideas_snapshot_latest_idx
  ON ideas_snapshot (as_of DESC, id DESC);

COMMENT ON TABLE ideas_snapshot IS
  'One JSON book per save. /private/ideas reads the newest row. Field units are in docs/ideas-payload.md.';

DO $grants$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'regime_app') THEN
    RAISE NOTICE 'regime_app is not created yet. Create it in the Neon console, then run this file again. Do not put the password in the repo.';
    RETURN;
  END IF;
  EXECUTE 'GRANT SELECT ON TABLE ideas_snapshot TO regime_app';
  EXECUTE 'GRANT USAGE, SELECT ON SEQUENCE ideas_snapshot_id_seq TO regime_app';
  EXECUTE 'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE ideas_snapshot FROM regime_app';
END
$grants$;
