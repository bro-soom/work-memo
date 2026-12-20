-- 받은 서류 자동 정리: 옮긴 서류·확인이 필요한 서류 기록 (되돌리기용)
CREATE TABLE doc_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  src_path TEXT NOT NULL,
  dest_path TEXT NOT NULL DEFAULT '',
  file_key TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  state TEXT NOT NULL DEFAULT 'pending', -- moved / pending / undone / ignored
  reason TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_doc_files_key ON doc_files(file_key);
CREATE INDEX idx_doc_files_at ON doc_files(at);
