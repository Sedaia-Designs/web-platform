/**
 * @file Admin auth settings: login lockout, session lifetimes and password hashing.
 *
 * The SQL helpers in lib/sql.ts take durations in minutes (Postgres
 * `make_interval(mins => …)`), so every duration here is in minutes too.
 */

/** Wrong passwords allowed before the account locks. `recordFailedLogin(…, maxAttempts, …)`. */
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;

/**
 * Window for counting failed attempts: a failure this long after the previous one starts the
 * count again. `recordFailedLogin(…, windowMinutes)`.
 */
export const MAX_FAILED_LOGIN_ATTEMPTS_WINDOW_MINUTES = 5;

/** How long a locked account stays locked. Always temporary. `recordFailedLogin(…, lockMinutes)`. */
export const LOCKOUT_DURATION_MINUTES = 5;

/**
 * Sign-out after this long without a POST, PUT or DELETE. The plan's default; it allows
 * 5–60 minutes. `getSession(…, idleMinutes)` and `touchSession(…, idleMinutes)`.
 */
export const IDLE_TIMEOUT_MINUTES = 15;

/** Lifetime of a stage 1 (`password_verified`) session; see `Stage`. `createSession`, `replaceTemporaryPassword`. */
export const PRE_LOGIN_SESSION_MINUTES = 5;

/** Absolute lifetime of a signed-in session, however active it is. `promoteSession`. */
export const SESSION_ABSOLUTE_LIFETIME_MINUTES = 4 * 60;

/**
 * Session cookie name. Hono adds the `__Host-` prefix, so the browser sees
 * `__Host-sedaia_admin`. lib/tokens.ts.
 */
export const SESSION_COOKIE_NAME = 'sedaia_admin';

/**
 * Random bytes in a session token. 32 bytes is 256 bits, and its SHA-256 is the
 * 32 bytes that `admin.sessions.token_hash` requires. `newSessionToken`.
 */
export const SESSION_TOKEN_BYTES = 32;

/** How long a sudo elevation lasts. `elevateSession`. */
export const ELEVATION_DURATION_MINUTES = 5;

/**
 * How long an invite works, and the temporary password `createUser` gives the invited account.
 * `createUser`, `insertInvite`.
 */
export const TEMPORARY_PASSWORD_LIFETIME_MINUTES = 24 * 60;

/** How long the link that confirms a new email address works. `startEmailChange(…, lifetimeMinutes)`. */
export const EMAIL_CHANGE_LIFETIME_MINUTES = 24 * 60;

/** Expired or revoked sessions are kept this long before `deleteStaleSessions` removes them. */
export const STALE_SESSION_RETENTION_MINUTES = 24 * 60;

/**
 * Largest request body the password route reads, in bytes. A username and a
 * 64-character password fit with plenty of room; anything bigger is answered 413
 * before it is parsed.
 */
export const PASSWORD_BODY_MAX_BYTES = 4 * 1024;

/**
 * Largest request body the passkey route reads, in bytes. A WebAuthn assertion
 * (`startAuthentication()`'s JSON) is usually well under 2 KB; anything bigger is
 * answered 413 before it is parsed.
 */
export const PASSKEY_BODY_MAX_BYTES = 16 * 1024;

/**
 * Longest username copied into `admin.audit_log`. The login route logs whatever was
 * typed, even for unknown users, so this keeps junk requests from bloating the log.
 */
export const AUDIT_USERNAME_MAX_LENGTH = 128;

/**
 * Shortest password accepted when choosing one, counted in Unicode code points.
 * NIST SP 800-63B allows 8 when a second factor is required (the passkey).
 */
export const PASSWORD_MIN_LENGTH = 8;

/**
 * Longest password accepted, counted in Unicode code points. NIST SP 800-63B
 * requires allowing at least 64; the cap only bounds hashing cost.
 */
export const PASSWORD_MAX_LENGTH = 64;

/**
 * scrypt cost factor as log₂ N, so N = 2^16. OWASP lists N=2^17, r=8, p=1 and
 * N=2^16, r=8, p=2 as equally strong; the second needs half the memory (64 MiB
 * instead of 128 MiB), which stays clear of the 128 MB Worker limit.
 */
export const SCRYPT_LOG_N = 16;

/** scrypt block size. With {@link SCRYPT_LOG_N}, sets memory use to 128 × N × r bytes. */
export const SCRYPT_R = 8;

/** scrypt parallelism: how many times the memory-hard mix runs. */
export const SCRYPT_P = 2;

/** Length in bytes of the derived hash. */
export const SCRYPT_KEY_LENGTH = 64;

/** Length in bytes of the random salt made for each new hash. */
export const SCRYPT_SALT_LENGTH = 16;

/**
 * Memory ceiling passed to scrypt as `maxmem`. Node refuses runs above 32 MiB by
 * default; this one needs 128 × N × r bytes (64 MiB), so allow that plus headroom.
 */
export const SCRYPT_MAX_MEMORY = 96 * 1024 * 1024;

/**
 * Highest parallelism accepted from a stored hash, so a tampered row can't make
 * a verify run for minutes.
 */
export const SCRYPT_MAX_P = 16;

/**
 * Shortest delay `sleepLikeHash` waits, in milliseconds. Matches the low end of a
 * real `verifyPassword` call with the scrypt settings above; re-measure with
 * `wrangler tail` after deploying and adjust.
 */
export const HASH_DELAY_MIN_MS = 150;

/** Longest delay `sleepLikeHash` waits, in milliseconds. */
export const HASH_DELAY_MAX_MS = 250;

/**
 * A real scrypt hash of a throwaway password, made with the settings above. The
 * login route verifies against it when there is no user, so that reply takes as
 * long as a wrong password. Not a secret. Regenerate it with `hashPassword` if the
 * scrypt settings change, so both paths keep running the same work.
 */
export const DUMMY_PASSWORD_HASH =
    '$scrypt$ln=16,r=8,p=2$IlXcUAYZLtSfuDy0/1tQHg==$/uXbtZ6TF9fSasSQVI9uBseusiUyEtVewpRxN/OW1HjDClNNm024V9c3yecl6Kz3QfnQL3kRMbTUrLvAS/EN8A==';

/**
 * Largest request body the account routes read, in bytes, except a new passkey's
 * (`PASSKEY_BODY_MAX_BYTES`). A display name, a nickname, or two 64-character passwords
 * fit with plenty of room.
 */
export const ACCOUNT_BODY_MAX_BYTES = 4 * 1024;

/**
 * Largest request body the audit routes read, in bytes. A 1,000-character note fits even with
 * every character escaped in the JSON.
 */
export const AUDIT_BODY_MAX_BYTES = 16 * 1024;

/** Longest review note, in characters once its ends are trimmed. Matches `admin.audit_reviews`. */
export const AUDIT_NOTE_MAX_LENGTH = 1000;

/**
 * Whether the storage routes still being written are mounted: listing, file details, uploads,
 * moves, deletes, usage and analytics. Their checks are in place but their work answers 501, so
 * they stay off, answering 404 like any unknown path, until they're finished. Specs turn it on
 * to test the checks. `GET /roots` and the grants routes are always mounted.
 */
export const STORAGE_DRAFT_ROUTES = false;

/**
 * The most year-old audit entries one cron run deletes, with their reviews, through
 * `admin.prune_audit_log`; the rest wait for the next hour. The year is fixed in the function.
 */
export const AUDIT_PRUNE_BATCH_SIZE = 5000;

/** Largest request body the user management routes read, in bytes. An invite fits easily. */
export const USERS_BODY_MAX_BYTES = 4 * 1024;

/** Longest display name, in characters once its ends are trimmed. Matches `admin.users`. */
export const DISPLAY_NAME_MAX_LENGTH = 100;

/** Longest passkey nickname, in characters once its ends are trimmed. Matches `admin.passkeys`. */
export const PASSKEY_NICKNAME_MAX_LENGTH = 64;

/**
 * The R2 folder profile pictures live in, as `<user id>/<name>.<ext>`. `admin.users.avatar_key`
 * must match that shape; see `avatarKey`.
 */
export const AVATAR_PREFIX = 'avatars/';

/**
 * The image types a profile picture can have, by content type, with the extension each is saved
 * as. The same as `admin.users.avatar_key` allows.
 */
export const AVATAR_IMAGE_TYPES = {
    'image/avif': 'avif',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
} as const;

/** Largest profile picture, in bytes. */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/** Most passkeys one account can register. */
export const ACCOUNT_PASSKEYS_MAX = 10;

/**
 * Put before a passkey registration challenge saved on a stage 2 session. The sudo step-up
 * saves its challenge in the same column, so the mark keeps either route from finishing with
 * the other's: `/account/passkeys/verify` accepts only a marked challenge, and a marked one never
 * matches what a browser signed for `/auth/elevate/verify`.
 */
export const REGISTRATION_CHALLENGE_PREFIX = 'register:';

/**
 * The R2 bucket behind the `ASSETS_BUCKET` binding, as storage grants name it. Every
 * file in it is public on `assets.sedaia-designs.org`.
 */
export const STORAGE_BUCKET = 'sedaia-web-platform-storage';

/**
 * Largest request body the storage routes read, in bytes. Their bodies are a few keys
 * and flags (no file bytes, which go straight to R2); anything bigger is answered 413
 * before it is parsed.
 */
export const STORAGE_BODY_MAX_BYTES = 4 * 1024;

/** Longest R2 object key, in UTF-8 bytes. */
export const STORAGE_KEY_MAX_BYTES = 1024;

/** Largest file one presigned PUT can upload to R2 (5 GiB, its single-request limit). */
export const STORAGE_UPLOAD_MAX_BYTES = 5 * 1024 * 1024 * 1024;

/**
 * Largest render image `PUT /renders/{id}/image` streams into R2, in bytes: Cloudflare's
 * request body limit, since the upload passes through the Worker.
 */
export const RENDER_IMAGE_MAX_BYTES = 100 * 1024 * 1024;

/** The image types a render can have, by content type, with the extension each is saved as. */
export const RENDER_IMAGE_TYPES = {
    'image/avif': 'avif',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
} as const;

/**
 * The smaller WebP copies the editor makes of a render's image in the browser. Each is staged
 * beside the image as `<variant>.webp` by `PUT /renders/{id}/image/{variant}`, and Publish
 * needs both.
 */
export const RENDER_VARIANTS = ['preview', 'thumbnail'] as const;

/** Largest preview or thumbnail `PUT /renders/{id}/image/{variant}` takes, in bytes. */
export const RENDER_VARIANT_MAX_BYTES = 10 * 1024 * 1024;

/**
 * The box each variant fits within, never enlarged. Must match the editor's `VARIANTS`
 * (`frontends/sedaia-admin/src/images/variants.ts`): an upload whose size isn't the render's image
 * fit within its box is refused.
 */
export const RENDER_VARIANT_BOXES = {
    preview: { width: 1920, height: 1080 },
    thumbnail: { width: 320, height: 320 },
} as const satisfies Record<
    (typeof RENDER_VARIANTS)[number],
    { width: number; height: number }
>;

/**
 * Most bytes of an upload read to find its format and size before it is stored. Enough for any
 * real file's header; one whose size isn't in its first few megabytes is refused.
 */
export const RENDER_IMAGE_HEADER_MAX_BYTES = 4 * 1024 * 1024;

/** The R2 folder an unpublished render's files wait in, under its id, until it is published. */
export const RENDER_STAGING_PREFIX = 'staging/renders/';

/**
 * The R2 custom metadata key each render file carries its render's id under, so a folder holding
 * another render's files isn't published into.
 */
export const RENDER_ID_METADATA = 'renderId';

/** The R2 folder published creations live in; a render's `base_path` follows it. */
export const CREATIONS_PREFIX = 'creations';

/**
 * How long a deleted render waits before the cron trigger removes its files and row, as
 * Postgres intervals: a day while it's unpublished, a week once it's published. Until then it
 * can be restored.
 */
export const RENDER_DELETE_GRACE = {
    unpublishedGrace: '1 day',
    publishedGrace: '7 days',
} as const;

/**
 * How long an unpublished render can go unchanged without its image before the cron trigger
 * treats it as an abandoned create and schedules it for deletion, as a Postgres interval.
 */
export const RENDER_ABANDONED_AGE = '1 day';

/** Most renders one cron run removes; the rest wait for the next run. */
export const RENDER_PURGE_BATCH = 25;

/**
 * Largest request body the release routes read, in bytes: enough for a full changelog and notes
 * (see `RELEASE_CHANGELOG_MAX_BYTES` and `RELEASE_NOTES_MAX_BYTES`) with JSON escaping. Build
 * files never pass through them.
 */
export const RELEASE_BODY_MAX_BYTES = 64 * 1024;

/** Longest release changelog, in UTF-8 bytes once its ends are trimmed. */
export const RELEASE_CHANGELOG_MAX_BYTES = 32 * 1024;

/** Longest release notes, in UTF-8 bytes once their ends are trimmed. */
export const RELEASE_NOTES_MAX_BYTES = 16 * 1024;

/**
 * How long a deleted release or build waits before the cron trigger removes its files and row,
 * as Postgres intervals: a day while it's a draft, a week once it's published or scheduled.
 * Until then it can be restored.
 */
export const RELEASE_DELETE_GRACE = {
    unpublishedGrace: '1 day',
    publishedGrace: '7 days',
} as const;

/** Most releases, and separately builds, one cron run removes; the rest wait for the next run. */
export const RELEASE_PURGE_BATCH = 25;

/**
 * How long a marketplace listing's snapshot is kept before the cron trigger syncs it again, as a
 * Postgres interval. A failed sync waits the same time, since `synced_at` is the last attempt.
 */
export const LISTING_SYNC_INTERVAL = '6 hours';

/** Most marketplace listings one cron run syncs; the rest wait for the next run. */
export const LISTING_SYNC_BATCH = 50;

/** How long one request to a marketplace may take before its listing's sync fails. */
export const LISTING_SYNC_TIMEOUT_MS = 15_000;

/** The `User-Agent` of every request to a marketplace: generic, with nothing about the site. */
export const LISTING_SYNC_USER_AGENT = 'sedaia-catalog-sync';

/** Most abandoned build uploads one cron run clears. */
export const RELEASE_UPLOAD_CLEANUP_BATCH = 100;

/** Longest build notes, in characters once their ends are trimmed. */
export const RELEASE_BUILD_NOTES_MAX_LENGTH = 2000;

/** Most builds one release can hold. */
export const RELEASE_BUILDS_MAX = 50;

/**
 * The build key of a single-build project's one build. The panel hides the key for those
 * projects, and the API uses this one when none is sent.
 */
export const SINGLE_BUILD_KEY = 'bundle';

/**
 * The R2 folder an unpublished build's file waits in, as `<build id>/<file name>`, until it is
 * published.
 */
export const RELEASE_STAGING_PREFIX = 'staging/releases/';

/**
 * The R2 folder published build files live in. `release_builds.cdn_path` is stored without it,
 * as the legacy tables do.
 */
export const RELEASE_DOWNLOADS_PREFIX = 'downloads/';

/**
 * How long a build upload's presigned PUT URL can be used to start the upload, in seconds. A
 * PUT that has started keeps going after it expires.
 */
export const RELEASE_UPLOAD_URL_SECONDS = 15 * 60;

/**
 * How long a started build upload can be finished, as a Postgres interval: its
 * `admin.storage_uploads` row's `expires_at`. Long enough for a large file on a slow line; after
 * it, the upload is abandoned and has to start again.
 */
export const RELEASE_UPLOAD_FINISH_WINDOW = '1 day';

/**
 * The content types a build file can be uploaded as. Everything on the asset bucket is served
 * from our own domain, so nothing a browser would render as a page or run as script (HTML, SVG,
 * XML, JavaScript) is allowed. A file of another type goes up as `application/octet-stream`.
 */
export const RELEASE_BUILD_CONTENT_TYPES = [
    'application/octet-stream',
    'application/zip',
    'application/x-zip-compressed',
    'application/gzip',
    'application/x-gzip',
    'application/x-tar',
    'application/x-xz',
    'application/zstd',
    'application/x-7z-compressed',
    'application/x-blender',
    'application/java-archive',
    'application/pdf',
    'application/x-msdownload',
    'application/vnd.microsoft.portable-executable',
    'application/x-msi',
    'application/x-apple-diskimage',
    'application/vnd.debian.binary-package',
    'application/x-rpm',
    'application/vnd.appimage',
] as const;
