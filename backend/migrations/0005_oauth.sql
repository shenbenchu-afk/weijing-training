-- Optional pre-registered MCP client. Revoking a parent credential invalidates every grant.
CREATE TABLE oauth_grants (
 hash TEXT PRIMARY KEY, credential TEXT NOT NULL REFERENCES credentials(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('code','access','refresh')),
 audience TEXT NOT NULL, challenge TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX oauth_expiry ON oauth_grants(expires);
CREATE INDEX oauth_parent ON oauth_grants(credential);
