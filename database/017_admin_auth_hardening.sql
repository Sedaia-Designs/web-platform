ALTER TABLE admin.sessions
    ADD COLUMN may_enroll boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT sessions_enroll_needs_stage_one
        CHECK (NOT may_enroll OR stage = 'password_verified');

ALTER TABLE admin.users
    ADD COLUMN last_failed_at timestamptz;