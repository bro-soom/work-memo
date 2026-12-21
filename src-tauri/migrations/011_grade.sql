-- 신용등급 (메모 연락처 줄의 "4등급"). 고객 목록 '등급' 칸·정렬에 씀
ALTER TABLE customers ADD COLUMN grade TEXT NOT NULL DEFAULT '';
