-- 바탕화면 스티커 메모와 상태별 목록 메모
CREATE TABLE boards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '새 목록',
  status TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  x REAL, y REAL, w REAL NOT NULL DEFAULT 200, h REAL NOT NULL DEFAULT 320,
  is_open INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  board_id INTEGER REFERENCES boards(id) ON DELETE SET NULL,
  board_sort REAL NOT NULL DEFAULT 0,
  body TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  x REAL, y REAL, w REAL NOT NULL DEFAULT 380, h REAL NOT NULL DEFAULT 480,
  is_open INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_notes_board ON notes(board_id);
CREATE INDEX idx_notes_customer ON notes(customer_id);
-- 메모에서 자동으로 읽은 견적·이력은 표시해 두고, 메모가 바뀌면 다시 만듭니다
ALTER TABLE quotes ADD COLUMN src TEXT NOT NULL DEFAULT '';
ALTER TABLE history ADD COLUMN src TEXT NOT NULL DEFAULT '';
