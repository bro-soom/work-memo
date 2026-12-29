-- 메모별 이전 내용 (12-29 숨형): 잘못 지우거나 덮어써도 그 메모만 되살리기
CREATE TABLE IF NOT EXISTS note_prev (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  note_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  written_at TEXT NOT NULL DEFAULT '',   -- 그 내용을 적은 때
  saved_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS note_prev_note ON note_prev(note_id, id);
-- 어느 화면에서 고쳐도 남도록 DB가 직접 기록. 쓰는 동안 자꾸 쌓이지 않게 10분에 한 번,
-- 다만 한 번에 20글자 넘게 줄면(통째로 지움·덮어씀) 바로 남김. 메모마다 최근 10개
CREATE TRIGGER IF NOT EXISTS note_prev_keep AFTER UPDATE OF body ON notes
WHEN OLD.body <> NEW.body AND TRIM(OLD.body) <> ''
  AND OLD.body IS NOT (SELECT body FROM note_prev WHERE note_id = OLD.id ORDER BY id DESC LIMIT 1)
  AND (LENGTH(OLD.body) - LENGTH(NEW.body) > 20
    OR NOT EXISTS (SELECT 1 FROM note_prev WHERE note_id = OLD.id AND saved_at > datetime('now','localtime','-10 minutes')))
BEGIN
  INSERT INTO note_prev (note_id, body, written_at) VALUES (OLD.id, OLD.body, OLD.updated_at);
  DELETE FROM note_prev WHERE note_id = OLD.id AND id NOT IN (SELECT id FROM note_prev WHERE note_id = OLD.id ORDER BY id DESC LIMIT 10);
END;
