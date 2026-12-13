-- Older archives and existing notes may omit the lane. Explicit choices
-- are stored per article, never on the champion or the opponent.
ALTER TABLE articles ADD COLUMN role TEXT
  CHECK(role IS NULL OR (section='matchups' AND role IN ('top','jungle','mid','bot','support')));
