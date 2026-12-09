-- Lighter hourly reminders job.
-- budget_checked holds "<month>:<book version>" from the last budget check, so books that have not
-- changed since then are skipped.
ALTER TABLE users ADD COLUMN budget_checked TEXT;
-- Lets the job read one month of entries instead of scanning every entry in the book.
CREATE INDEX records_entry_date ON records(book_id, kind, json_extract(data, '$.date'));
