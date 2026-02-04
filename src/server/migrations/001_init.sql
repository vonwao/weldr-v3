CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT,
  created_at INTEGER,
  head_change_id TEXT
);

CREATE TABLE IF NOT EXISTS changes (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),
  change_id TEXT,
  parent_ids TEXT,
  message TEXT,
  author TEXT,
  timestamp INTEGER,
  data TEXT
);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  user_id TEXT,
  last_seen INTEGER
);
