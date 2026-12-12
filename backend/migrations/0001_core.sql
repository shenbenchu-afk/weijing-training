-- No demo users or business records. Static catalog lives with the release.
CREATE TABLE admin (
 id INTEGER PRIMARY KEY CHECK (id=1), username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL,
 verifier TEXT NOT NULL, iterations INTEGER NOT NULL
);
CREATE TABLE sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE INDEX session_expiry ON sessions(expires);
CREATE TABLE credentials (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('read','read_write','sync')),
 suffix TEXT NOT NULL, created_at TEXT NOT NULL, hash TEXT UNIQUE NOT NULL
);
CREATE TABLE attempts (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX attempt_expiry ON attempts(expires);
CREATE TABLE accounts (
 id TEXT PRIMARY KEY, region TEXT NOT NULL, display_name TEXT NOT NULL, season TEXT NOT NULL,
 version TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(id,region)
);
CREATE TABLE matches (
 id TEXT PRIMARY KEY, account TEXT NOT NULL, region TEXT NOT NULL, season TEXT NOT NULL, game_id TEXT,
 start_ms INTEGER NOT NULL, duration INTEGER NOT NULL CHECK(duration>0), champion TEXT NOT NULL, role TEXT,
 data TEXT NOT NULL CHECK(json_valid(data)), raw TEXT CHECK(raw IS NULL OR json_valid(raw)), revision INTEGER NOT NULL,
 FOREIGN KEY(account,region) REFERENCES accounts(id,region),
 UNIQUE(region,game_id,account), UNIQUE(account,start_ms), UNIQUE(id,account)
);
CREATE INDEX by_game ON matches(region,game_id);
CREATE INDEX by_season ON matches(account,season,start_ms);
CREATE INDEX by_hero ON matches(account,champion,role,start_ms);
CREATE TABLE snapshots (
 id TEXT PRIMARY KEY, account TEXT NOT NULL, region TEXT NOT NULL, season TEXT NOT NULL, time TEXT NOT NULL,
 data TEXT NOT NULL CHECK(json_valid(data)), FOREIGN KEY(account,region) REFERENCES accounts(id,region),
 UNIQUE(account,time)
);
CREATE INDEX rank_history ON snapshots(account,season,time);
CREATE TABLE cycles (
 id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), round INTEGER NOT NULL CHECK(round BETWEEN 1 AND 999999),
 a TEXT, b TEXT, c TEXT, revision INTEGER NOT NULL, closed_at TEXT,
 FOREIGN KEY(a,account) REFERENCES matches(id,account), FOREIGN KEY(b,account) REFERENCES matches(id,account),
 FOREIGN KEY(c,account) REFERENCES matches(id,account),
 CHECK(a<>b AND b<>c AND a<>c)
);
CREATE UNIQUE INDEX active_cycle ON cycles(account) WHERE closed_at IS NULL;
CREATE TABLE articles (
 id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id),
 section TEXT NOT NULL CHECK(section IN ('reviews','insights','heroes','matchups')),
 champion TEXT, opponent TEXT, title TEXT NOT NULL, body TEXT NOT NULL, summary TEXT NOT NULL,
 format TEXT NOT NULL CHECK(format IN ('markdown','text')), version TEXT, source TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL,
 UNIQUE(id,account)
);
CREATE INDEX article_list ON articles(account,section,champion,created_at);
CREATE TABLE article_matches (
 article_id TEXT NOT NULL, match_id TEXT NOT NULL, account TEXT NOT NULL, position INTEGER NOT NULL,
 PRIMARY KEY(article_id,match_id),
 FOREIGN KEY(article_id,account) REFERENCES articles(id,account) ON DELETE CASCADE,
 FOREIGN KEY(match_id,account) REFERENCES matches(id,account)
);
CREATE INDEX review_state ON article_matches(match_id);
CREATE TABLE builds (
 id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), champion TEXT NOT NULL,
 role TEXT NOT NULL, system TEXT NOT NULL, variant TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
 revision INTEGER NOT NULL, UNIQUE(account,champion,role,system,variant)
);
CREATE TABLE media (
 id TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
 sha256 TEXT NOT NULL, crc32 INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE article_media (
 article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
 media_id TEXT NOT NULL REFERENCES media(id), PRIMARY KEY(article_id,media_id)
);
CREATE INDEX media_usage ON article_media(media_id);
CREATE TABLE preferences (account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, data TEXT NOT NULL CHECK(json_valid(data)));
CREATE TABLE benchmarks (id TEXT PRIMARY KEY, region TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)));
CREATE TABLE analyses (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, data TEXT NOT NULL CHECK(json_valid(data)));
CREATE INDEX analysis_owner ON analyses(account);
-- Force all-or-nothing compare-and-swap for multi-statement writes.
CREATE TABLE write_guard (ok INTEGER NOT NULL CHECK(ok=1));
