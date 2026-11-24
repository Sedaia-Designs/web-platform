-- AI-written at the user's request: a single-use password confirmation for minor
-- destructive actions within a user's own space (deleting a blog post or a stored CDN
-- file). Dangerous operations (user management, administrative actions) still need a
-- passkey step-up (`elevated_until`). `/auth/check` sets it; the next guarded action
-- consumes it.
ALTER TABLE admin.sessions
    ADD COLUMN danger_confirmed boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT sessions_danger_confirmation_needs_authentication
        CHECK (NOT danger_confirmed OR stage = 'authenticated');
