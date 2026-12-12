-- Only used by sites that run without R2. Rows point to immutable KV keys.
-- Neither table is a business table. Backups contain the original media bytes.
CREATE TABLE private_files (
    name TEXT PRIMARY KEY,
    object_key TEXT UNIQUE NOT NULL,
    size INTEGER NOT NULL CHECK (size > 0),
    sha256 TEXT NOT NULL
);
CREATE TABLE private_releases (
    version TEXT PRIMARY KEY,
    manifest TEXT NOT NULL CHECK (json_valid(manifest)),
    created_at INTEGER NOT NULL
);
