-- 진행 보드에서 떼어 내어 따로 창으로 둔 칸 (위치는 boards.x, y, w, h)
ALTER TABLE boards ADD COLUMN detached INTEGER NOT NULL DEFAULT 0;
