-- 자동으로 모으는 칸 (12-24 숨형): 메모에 "□ 용증"·"▣ 용증"이 있는 메모를 옮기지 않고 그 칸에 함께 보여 줌.
-- ▣로 바꿔도 남아 있고, 숨형이 '용증 끝남'으로 처리해야 빠짐 (auto_hide = 뺀 메모 번호 JSON 배열)
-- auto_kw = 쉼표로 나눈 글자들 (예: "용증,용도증빙"). 비어 있으면 보통 칸
ALTER TABLE boards ADD COLUMN auto_kw TEXT NOT NULL DEFAULT '';
UPDATE boards SET auto_kw = '용증,용도증빙' WHERE title LIKE '%용도증빙%';
ALTER TABLE boards ADD COLUMN auto_hide TEXT NOT NULL DEFAULT '[]';
