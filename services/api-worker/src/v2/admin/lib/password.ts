import { Buffer } from 'node:buffer';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import {
    PASSWORD_MAX_LENGTH,
    PASSWORD_MIN_LENGTH,
    SCRYPT_KEY_LENGTH,
    SCRYPT_LOG_N,
    SCRYPT_MAX_MEMORY,
    SCRYPT_MAX_P,
    SCRYPT_P,
    SCRYPT_R,
    SCRYPT_SALT_LENGTH,
} from '~/v2/admin/constants.ts';

/**
 * Normalizes a password to Unicode NFKC so the same visible characters always
 * produce the same hash. Apply this before checking and before hashing.
 */
function normalizePassword(password: string): string {
    return password.normalize('NFKC');
}

/**
 * Checks a password against NIST SP 800-63B and the OWASP guidance: any
 * printable character is allowed, including spaces, Unicode and emoji, and
 * there are no composition rules. Only control characters and unpaired
 * surrogates are rejected.
 */
export function checkPassword(password: string): boolean {
    // \p{Cc}: control characters (null, tab, newline, ...); \p{Cs}: lone surrogates.
    const allowedCharacters = /^[^\p{Cc}\p{Cs}]*$/u;
    const normalized = normalizePassword(password);
    // Count code points, not UTF-16 units, so an emoji counts as one character.
    const length = [...normalized].length;
    return (
        PASSWORD_MIN_LENGTH <= length &&
        length <= PASSWORD_MAX_LENGTH &&
        allowedCharacters.test(normalized)
    );
}

/** `$scrypt$ln=<log2 N>,r=<r>,p=<p>$<salt base64>$<hash base64>`, as {@link hashPassword} writes it. */
const STORED_HASH_FORMAT =
    /^\$scrypt\$ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/;

/** scrypt cost settings, as stored in the hash string. */
interface ScryptSettings {
    logN: number;
    r: number;
    p: number;
}

/**
 * Runs scrypt on a normalized password and wraps Node's callback API in a promise.
 */
function deriveKey(
    password: string,
    salt: Buffer,
    keyLength: number,
    { logN, r, p }: ScryptSettings,
): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        scrypt(
            normalizePassword(password),
            salt,
            keyLength,
            { N: 2 ** logN, r, p, maxmem: SCRYPT_MAX_MEMORY },
            (error, derivedKey) =>
                error ? reject(error) : resolve(derivedKey),
        );
    });
}

/**
 * Hashes a password with scrypt and a fresh random salt.
 *
 * The result stores the algorithm, cost settings, salt and hash together, as
 * `$scrypt$ln=16,r=8,p=2$<salt base64>$<hash base64>`, so a later verify can read
 * the settings back and the costs can be raised without breaking old hashes.
 *
 * @param password The plain-text password, as the user typed it.
 * @return A promise that resolves to the encoded hash string.
 */
export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(SCRYPT_SALT_LENGTH);
    const hash = await deriveKey(password, salt, SCRYPT_KEY_LENGTH, {
        logN: SCRYPT_LOG_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
    });

    return (
        `$scrypt$ln=${SCRYPT_LOG_N},r=${SCRYPT_R},p=${SCRYPT_P}` +
        `$${salt.toString('base64')}$${hash.toString('base64')}`
    );
}

/**
 * Checks a password against a hash produced by {@link hashPassword}.
 *
 * The cost settings and salt are read from the stored string, not from the
 * current constants, so hashes made with older settings still verify. A
 * malformed or unsupported stored hash returns `false` instead of throwing.
 *
 * @param password The plain-text password, as the user typed it.
 * @param stored The encoded hash string from `admin.users.password_hash`.
 * @return A promise that resolves to `true` only if the password matches.
 */
export async function verifyPassword(
    password: string,
    stored?: string,
): Promise<boolean> {
    if (!stored) {
        return false;
    }

    const match = STORED_HASH_FORMAT.exec(stored);
    if (!match) {
        return false;
    }

    const [, logN, r, p, saltBase64, hashBase64] = match;
    const settings: ScryptSettings = {
        logN: Number(logN),
        r: Number(r),
        p: Number(p),
    };
    if (settings.r < 1 || settings.p < 1 || settings.p > SCRYPT_MAX_P) {
        return false;
    }

    const salt = Buffer.from(saltBase64, 'base64');
    const expected = Buffer.from(hashBase64, 'base64');
    if (salt.length === 0 || expected.length === 0) {
        return false;
    }

    let actual: Buffer;
    try {
        // Derive a key of the stored length, so both buffers are the same size.
        actual = await deriveKey(password, salt, expected.length, settings);
    } catch {
        // scrypt rejects settings it can't run, e.g. ones above SCRYPT_MAX_MEMORY.
        return false;
    }

    // Constant-time comparison, so response timing reveals nothing about the hash.
    return timingSafeEqual(actual, expected);
}
