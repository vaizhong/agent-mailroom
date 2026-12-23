CREATE TABLE console_sessions (
  digest TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);
CREATE INDEX console_session_expiry ON console_sessions(expires);
