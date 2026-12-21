-- 신용등급 (메모 연락처 줄의 "4등급"). BNK캐피탈 기준 등급이라 참고로만 표시 (정렬은 NICE·KCB 점수)
ALTER TABLE customers ADD COLUMN grade TEXT NOT NULL DEFAULT '';
