-- 보드 줄에 보일 메모 제목 (12-28 숨형). 비어 있으면 예전처럼 고객 이름·첫 줄
ALTER TABLE notes ADD COLUMN title TEXT NOT NULL DEFAULT '';
