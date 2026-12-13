-- One current result per connected key. No request parameters or tokens.
CREATE TABLE oauth_status (
 credential TEXT PRIMARY KEY REFERENCES credentials(id),
 code_expires INTEGER NOT NULL,
 stage TEXT NOT NULL,
 updated_at INTEGER NOT NULL
);
