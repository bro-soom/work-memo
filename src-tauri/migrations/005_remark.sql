-- 고객 상세 '메모 밖 정보'의 특이사항 메모
ALTER TABLE customers ADD COLUMN remark TEXT NOT NULL DEFAULT '';
