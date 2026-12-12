-- An unreferenced media row and its private R2 deletion ticket change atomically.
CREATE TABLE media_deletions (
  id TEXT PRIMARY KEY,
  owner TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX media_created ON media(created_at DESC, id);
CREATE INDEX media_digest ON media(sha256);

CREATE TRIGGER media_deleted AFTER DELETE ON media
BEGIN
  INSERT INTO media_deletions(id) VALUES(OLD.id);
END;
CREATE TRIGGER media_delete_before_reuse BEFORE INSERT ON media
WHEN EXISTS(SELECT 1 FROM media_deletions WHERE id=NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'media deletion pending');
END;

-- Empty restores stage bytes under their final key. Never race a deletion
-- against staging, including a retry after a transient R2 failure.
CREATE TRIGGER media_hold_restore BEFORE INSERT ON archive_jobs
WHEN NEW.operation='restore' AND EXISTS(SELECT 1 FROM media_deletions)
BEGIN
  SELECT RAISE(ABORT, 'media deletion pending');
END;
CREATE TRIGGER media_hold_delete BEFORE DELETE ON media
WHEN EXISTS(SELECT 1 FROM archive_jobs WHERE operation='restore' AND expires>unixepoch()*1000)
BEGIN
  SELECT RAISE(ABORT, 'restore in progress');
END;
