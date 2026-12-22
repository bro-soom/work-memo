-- iM캐피탈 이름 통일: IM·아파트론·주택담보 상품 이름도 같은 금융사로. 숨형이 이미 넣은 이름이 있으면 그 이름을 따름
INSERT OR IGNORE INTO lender_aliases (alias, name)
SELECT a.alias, COALESCE((SELECT name FROM lender_aliases WHERE alias IN ('im캐피탈', 'im', '아이엠캐피탈', 'im아파트론') ORDER BY alias DESC LIMIT 1), 'iM캐피탈')
FROM (SELECT 'im' AS alias UNION ALL SELECT 'im캐피탈' UNION ALL SELECT 'im캐' UNION ALL SELECT '아이엠캐피탈' UNION ALL SELECT 'im아파트론' UNION ALL SELECT 'im주택담보') a;
