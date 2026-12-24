-- 고객 서류 폴더 (12-24 숨형): 새 고객은 폴더 이름 끝에 고객번호를 붙여, 폴더를 옮겨도 번호로 찾음
-- folder_num 1 = 번호 붙은 폴더를 쓰는 고객, 0 = 그전부터 있던 고객 (옛 폴더는 프로그램이 찾거나 옮기지 않음)
ALTER TABLE customers ADD COLUMN folder_num INTEGER NOT NULL DEFAULT 1;
UPDATE customers SET folder_num = 0;
-- 폴더를 마지막으로 정리한 자리: work(진행 중) / done(기표) / stop(부결·보류)
ALTER TABLE customers ADD COLUMN folder_at TEXT NOT NULL DEFAULT 'work';
-- 자동으로 옮긴 폴더 기록 (되돌리기용)
CREATE TABLE folder_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  from_path TEXT NOT NULL,
  to_path TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'moved', -- moved / undone
  at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_folder_moves_at ON folder_moves(at);
