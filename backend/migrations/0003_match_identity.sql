-- The same account cannot start two overlapping games if either identity is unresolved.
CREATE TRIGGER uncertain_insert BEFORE INSERT ON matches
WHEN EXISTS(SELECT 1 FROM matches m WHERE m.account=NEW.account
 AND m.start_ms BETWEEN NEW.start_ms-86400000 AND NEW.start_ms+86400000
 AND (m.game_id IS NULL OR NEW.game_id IS NULL)
 AND m.start_ms < NEW.start_ms+max(NEW.duration*1000,120000)
 AND NEW.start_ms < m.start_ms+max(m.duration*1000,120000))
BEGIN
 SELECT RAISE(ABORT,'uncertain_game');
END;
CREATE TRIGGER shared_game_insert BEFORE INSERT ON matches
WHEN EXISTS(SELECT 1 FROM matches m WHERE m.region=NEW.region AND m.game_id=NEW.game_id
 AND (m.start_ms/1000<>NEW.start_ms/1000 OR m.duration<>NEW.duration))
BEGIN
 SELECT RAISE(ABORT,'inconsistent_game');
END;
CREATE TRIGGER shared_game_update BEFORE UPDATE OF game_id ON matches
WHEN EXISTS(SELECT 1 FROM matches m WHERE m.region=NEW.region AND m.game_id=NEW.game_id
 AND (m.start_ms/1000<>NEW.start_ms/1000 OR m.duration<>NEW.duration))
BEGIN
 SELECT RAISE(ABORT,'inconsistent_game');
END;
