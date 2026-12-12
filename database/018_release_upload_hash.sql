-- A release build's presigned upload declares its file's SHA-256 when it starts; finishing it
-- compares the uploaded object against that. The storage panel's uploads leave it empty.
ALTER TABLE admin.storage_uploads
    ADD COLUMN sha256 char(64) CHECK (sha256 ~ '^[0-9a-f]{64}$');

-- Finishing or restarting an upload looks it up by its object.
CREATE INDEX storage_uploads_object ON admin.storage_uploads (bucket, key);
