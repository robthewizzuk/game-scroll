-- A random key for a single upload, never a device key. The digest is
-- salted with that key, so equal reports from different batches don't match.
CREATE TABLE IF NOT EXISTS report_receipts (
  id     TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  at     INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS report_receipts_at ON report_receipts (at);
