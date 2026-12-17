CREATE TABLE IF NOT EXISTS social_post_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  status TEXT NOT NULL DEFAULT 'para_postar'
    CHECK (status IN ('para_postar', 'postado', 'arquivo')),
  property_id TEXT NOT NULL CHECK (length(property_id) BETWEEN 1 AND 100),
  property_title TEXT NOT NULL CHECK (length(property_title) BETWEEN 1 AND 300)
);

CREATE INDEX IF NOT EXISTS idx_social_post_cards_status_id
  ON social_post_cards (status, id ASC);
