-- 고객 화면에서 직접 고친 값 지키기: manual = 직접 고친 칸 이름 목록(JSON), 이 칸은 메모를 다시 읽어도 안 바뀜
ALTER TABLE customers ADD COLUMN manual TEXT NOT NULL DEFAULT '[]';
-- 직접 적은 기표일·진행금액 (비어 있으면 메모에서 읽은 값)
ALTER TABLE customers ADD COLUMN funded_at TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN deal_amt TEXT NOT NULL DEFAULT '';
