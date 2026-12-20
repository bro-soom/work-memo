-- 휴지통: 지운 메모·고객을 30일 동안 보관 (되살리기 가능)
CREATE TABLE IF NOT EXISTS trash (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,          -- note | customer
  label TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL,          -- 지울 때의 내용 (JSON)
  deleted_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
