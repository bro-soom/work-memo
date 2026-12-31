-- 고객 화면에서 직접 고친 담보제공자 정보 (12-31 숨형). 비어 있으면 메모에서 읽은 값을 보임
ALTER TABLE customers ADD COLUMN provider_rrn TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN provider_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN provider_carrier TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN provider_nice TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN provider_kcb TEXT NOT NULL DEFAULT '';
