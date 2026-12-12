-- start_ms is unique within an account. A separate plain history index
-- would duplicate the existing constraint. Include the filter for hero lists.
CREATE INDEX history_champion ON matches(account,champion,start_ms DESC,id DESC);
CREATE INDEX history_ranked ON matches(account,region,season,start_ms DESC,id DESC);
CREATE INDEX notes_recent ON articles(account,section,created_at DESC,id DESC);
CREATE INDEX benchmark_scope ON benchmarks(region,json_extract(data,'$.version'),json_extract(data,'$.hero'),json_extract(data,'$.position'));
