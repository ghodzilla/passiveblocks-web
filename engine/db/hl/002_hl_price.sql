-- Price tape for paper marks.
-- Apply after 001_init.sql. The package does not execute this file.
-- It does not add roles, grants, or credentials.
-- One row per coin per minute. The engine prunes the SQLite copy
-- after 8 days. This file does not delete Neon rows.

CREATE TABLE IF NOT EXISTS hl.hl_price (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ts timestamptz NOT NULL,
    market text NOT NULL,
    mid numeric NOT NULL,
    UNIQUE (ts, market)
);

CREATE INDEX IF NOT EXISTS hl_price_market_ts ON hl.hl_price (market, ts);

COMMENT ON TABLE hl.hl_price IS 'paper/simulation public mids';
