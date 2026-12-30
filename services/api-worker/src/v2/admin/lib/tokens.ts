// Session token and cookie helpers for admin auth.
//
// The browser holds only the raw token, in the `__Host-sedaia_admin` cookie. The
// database holds only its SHA-256 (`admin.sessions.token_hash`), so a leaked table
// can't be replayed as cookies. Everything else about the session lives in that row.
//
//     const { token, hash } = await newSessionToken();
//     await createSession(db, hash, user.id, ip, userAgent);
//     setSessionCookie(c, token, expiresAt);
//
//     const hash = await readSessionHash(c);   // null when there's no usable cookie
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { SESSION_COOKIE_NAME, SESSION_TOKEN_BYTES } from '~/v2/admin/constants';

/** A freshly made token and the hash to store for it. */
export interface SessionToken {
    /** Base64url text for the cookie. Never store or log it. */
    token: string;
    /** SHA-256 of `token`, for the `token_hash` column. */
    hash: Uint8Array;
}

/** Base64url length of {@link SESSION_TOKEN_BYTES} bytes, without padding. */
const TOKEN_LENGTH = Math.ceil((SESSION_TOKEN_BYTES * 4) / 3);
/** A well-formed cookie value: exactly {@link TOKEN_LENGTH} base64url characters. */
export const TOKEN_PATTERN = new RegExp(`^[A-Za-z0-9_-]{${TOKEN_LENGTH}}$`);

/**
 * Makes a new random session token and its hash.
 *
 * Call it whenever a session is created, moves from stage 1 to stage 2 (the passkey
 * step or passkey enrollment), or stays in stage 1 through a password reset, so a token
 * seen before the change is useless after it. See `Stage` for the stages.
 *
 * @return The token for the cookie and its hash for the database.
 */
export async function newSessionToken(): Promise<SessionToken> {
    const bytes = crypto.getRandomValues(new Uint8Array(SESSION_TOKEN_BYTES));
    const token = toBase64Url(bytes);
    return { token, hash: await hashToken(token) };
}

/**
 * Hashes a token for the `token_hash` column with SHA-256.
 *
 * A fast hash is enough here: the token is 256 random bits, so it can't be
 * brute-forced, and an unsalted hash lets the column be looked up by index.
 *
 * @param token The base64url token from the cookie.
 * @return The 32-byte digest.
 */
export async function hashToken(token: string): Promise<Uint8Array> {
    const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(token),
    );
    return new Uint8Array(digest);
}

/**
 * A session's public id: the first 32 hex digits of SHA-256 over its token hash. The same
 * value `SESSION_ID_SQL` in sql.ts computes, for the audit log's `session_id` column.
 *
 * @param hash The session's `token_hash`, as from {@link hashToken}.
 * @return 32 lowercase hex digits.
 */
export async function sessionPublicId(hash: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(hash));
    return Array.from(new Uint8Array(digest, 0, 16), (byte) =>
        byte.toString(16).padStart(2, '0'),
    ).join('');
}

/**
 * Sets the session cookie: `__Host-` prefixed (so Secure, Path=/ and no Domain),
 * HttpOnly and SameSite=Strict.
 *
 * @param c The request context.
 * @param token The raw token from {@link newSessionToken}.
 * @param expires When the browser should drop it; pass the row's `absolute_expires_at`.
 */
export function setSessionCookie(
    c: Context,
    token: string,
    expires: Date,
): void {
    setCookie(c, SESSION_COOKIE_NAME, token, {
        prefix: 'host',
        httpOnly: true,
        sameSite: 'Strict',
        expires,
    });
}

/**
 * Reads the session cookie and returns its hash, ready for a `token_hash` lookup.
 *
 * A cookie that isn't shaped like one of our tokens is treated as missing, so junk
 * never reaches the database.
 *
 * @param c The request context.
 * @return The token's hash, or `null` when there is no well-formed cookie.
 */
export async function readSessionHash(c: Context): Promise<Uint8Array | null> {
    const token = getCookie(c, SESSION_COOKIE_NAME, 'host');
    if (!token || !TOKEN_PATTERN.test(token)) return null;
    return hashToken(token);
}

/**
 * Removes the session cookie (logout, or a session the guard rejected).
 *
 * @param c The request context.
 */
export function clearSessionCookie(c: Context): void {
    deleteCookie(c, SESSION_COOKIE_NAME, { prefix: 'host' });
}

/** Encodes bytes as unpadded base64url, safe in a cookie value. */
function toBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}
