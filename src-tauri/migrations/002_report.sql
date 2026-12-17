ALTER TABLE customers ADD COLUMN report_text TEXT NOT NULL DEFAULT '';
CREATE TABLE status_rules (abbr TEXT PRIMARY KEY, report TEXT NOT NULL);
INSERT INTO status_rules (abbr, report) VALUES ('직견', '서류준비중');
