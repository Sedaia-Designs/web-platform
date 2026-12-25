-- One report per audit log entry. The API checks for an earlier report first, but two sent together
-- would both pass that check, so the database refuses the second.
CREATE UNIQUE INDEX audit_reviews_one_report ON admin.audit_reviews (entry_id)
    WHERE status = 'reported';
