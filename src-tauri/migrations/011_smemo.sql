-- Smemo 가져오기 기록: Smemo 메모 파일 1개 → 만든 스티커 메모 번호들 (다시 가져올 때 같은 파일은 건너뛰거나 고침)
CREATE TABLE smemo_files (
  file TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  note_ids TEXT NOT NULL DEFAULT '[]',
  imported_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
