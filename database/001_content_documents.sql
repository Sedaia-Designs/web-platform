CREATE TABLE IF NOT EXISTS content_documents (
    document_key TEXT PRIMARY KEY,
    document_type TEXT NOT NULL CHECK (document_type IN ('json', 'markdown')),
    json_content JSONB,
    text_content TEXT,
    source_sha256 CHAR(64) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT content_documents_payload_check CHECK (
        (document_type = 'json' AND json_content IS NOT NULL AND text_content IS NULL)
        OR
        (document_type = 'markdown' AND text_content IS NOT NULL AND json_content IS NULL)
    )
);
