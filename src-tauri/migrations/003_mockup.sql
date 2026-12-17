ALTER TABLE customers ADD COLUMN existing_loans TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN recent_trade TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN tag TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN changed_at TEXT NOT NULL DEFAULT '';
UPDATE customers SET status = '승인' WHERE status = '심사승인';
CREATE TABLE quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  lender TEXT NOT NULL DEFAULT '',
  rank TEXT NOT NULL DEFAULT '',
  ltv TEXT NOT NULL DEFAULT '',
  limit_amt TEXT NOT NULL DEFAULT '',
  available TEXT NOT NULL DEFAULT '',
  rate TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_quotes_customer ON quotes(customer_id);
CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX idx_history_customer ON history(customer_id);
