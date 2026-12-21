-- 대시보드 '진행 중 고객 · 일정' 카드에 보일 칸인지 (1 = 보임)
ALTER TABLE boards ADD COLUMN on_dash INTEGER NOT NULL DEFAULT 1;
