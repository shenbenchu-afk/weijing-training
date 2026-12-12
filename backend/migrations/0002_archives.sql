-- Monotonic watermark spans all business tables. No secrets or backup jobs enter the export.
CREATE TABLE archive_version (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
INSERT INTO archive_version (id,revision) VALUES(1,0);
CREATE TABLE archive_jobs (
  id TEXT PRIMARY KEY, operation TEXT NOT NULL CHECK(operation IN ('export','restore')),
  sid TEXT NOT NULL, expires INTEGER NOT NULL, header TEXT NOT NULL CHECK(json_valid(header)),
  signature TEXT NOT NULL
);
CREATE INDEX archive_expiry ON archive_jobs(expires);
CREATE TABLE archive_pages (
  job TEXT NOT NULL REFERENCES archive_jobs(id) ON DELETE CASCADE, tab TEXT NOT NULL,
  offset INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(job,tab,offset)
);
CREATE TABLE archive_files (
  job TEXT NOT NULL REFERENCES archive_jobs(id) ON DELETE CASCADE, media_id TEXT NOT NULL,
  PRIMARY KEY(job,media_id)
);
CREATE TABLE archive_guard (ok INTEGER NOT NULL CHECK(ok=1));

CREATE TRIGGER archive_accounts_insert AFTER INSERT ON accounts
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_accounts_update AFTER UPDATE ON accounts
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_accounts_delete AFTER DELETE ON accounts
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_matches_insert AFTER INSERT ON matches
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_matches_update AFTER UPDATE ON matches
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_matches_delete AFTER DELETE ON matches
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_snapshots_insert AFTER INSERT ON snapshots
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_snapshots_update AFTER UPDATE ON snapshots
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_snapshots_delete AFTER DELETE ON snapshots
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_cycles_insert AFTER INSERT ON cycles
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_cycles_update AFTER UPDATE ON cycles
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_cycles_delete AFTER DELETE ON cycles
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_articles_insert AFTER INSERT ON articles
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_articles_update AFTER UPDATE ON articles
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_articles_delete AFTER DELETE ON articles
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_article_matches_insert AFTER INSERT ON article_matches
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_article_matches_update AFTER UPDATE ON article_matches
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_article_matches_delete AFTER DELETE ON article_matches
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_builds_insert AFTER INSERT ON builds
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_builds_update AFTER UPDATE ON builds
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_builds_delete AFTER DELETE ON builds
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_media_insert AFTER INSERT ON media
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_media_update AFTER UPDATE ON media
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_media_delete AFTER DELETE ON media
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_article_media_insert AFTER INSERT ON article_media
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_article_media_update AFTER UPDATE ON article_media
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_article_media_delete AFTER DELETE ON article_media
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_preferences_insert AFTER INSERT ON preferences
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_preferences_update AFTER UPDATE ON preferences
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_preferences_delete AFTER DELETE ON preferences
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_benchmarks_insert AFTER INSERT ON benchmarks
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_benchmarks_update AFTER UPDATE ON benchmarks
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_benchmarks_delete AFTER DELETE ON benchmarks
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_analyses_insert AFTER INSERT ON analyses
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_analyses_update AFTER UPDATE ON analyses
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER archive_analyses_delete AFTER DELETE ON analyses
BEGIN
  UPDATE archive_version SET revision=revision+1 WHERE id=1;
END;
