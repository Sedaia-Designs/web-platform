// Mints and parses CI API keys: `sedaia_ci_<lookup>_<secret>`.
//
// `lookup` is 12 lowercase base32 characters (60 bits) and is stored in the clear, to find
// the row. `secret` is 32 random bytes as unpadded base64url. The database holds only the
// SHA-256 of the whole token, so a leaked table can't be replayed as keys.
//
//     const { token, lookup, hash } = await mintApiKey();   // show `token` once, store the rest
//     const parsed = parseApiKey(header);                   // null unless well-formed
import { hashToken } from '~/v2/admin/lib/tokens';
import {
    API_KEY_LOOKUP_LENGTH,
    API_KEY_PREFIX,
    API_KEY_SECRET_BYTES,
} from './constants';

/** A freshly made key and what to store for it. */
export interface MintedApiKey {
    /** The full token, shown once. Never store or log it. */
    token: string;
    /** The public lookup part, for the `lookup` column. */
    lookup: string;
    /** SHA-256 of `token`, for the `secret_hash` column. */
    hash: Uint8Array;
}

/** A well-formed token's lookup part. */
export interface ParsedApiKey {
    token: string;
    lookup: string;
}

/** The base32 alphabet of the lookup: 32 characters, so a byte maps onto it with `& 31`. */
const LOOKUP_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/** A well-formed token: the prefix, a 12 character lookup and a 43 character secret. */
const TOKEN_PATTERN = /^sedaia_ci_([a-z2-7]{12})_([A-Za-z0-9_-]{43})$/;

/**
 * Makes a new random key and its hash.
 *
 * Each lookup character is a random byte masked to 5 bits. 256 is a multiple of 32, so
 * every character is equally likely.
 *
 * @return The token to show once, its lookup and the hash to store.
 */
export async function mintApiKey(): Promise<MintedApiKey> {
    const lookupBytes = crypto.getRandomValues(
        new Uint8Array(API_KEY_LOOKUP_LENGTH),
    );
    const lookup = Array.from(
        lookupBytes,
        (byte) => LOOKUP_ALPHABET[byte & 31],
    ).join('');
    const secret = toBase64Url(
        crypto.getRandomValues(new Uint8Array(API_KEY_SECRET_BYTES)),
    );
    const token = `${API_KEY_PREFIX}${lookup}_${secret}`;
    return { token, lookup, hash: await hashToken(token) };
}

/**
 * Checks that a string is shaped like a CI API key and reads its lookup.
 *
 * @param token The candidate token, without the `Bearer ` scheme.
 * @return The token and its lookup, or `null` when it isn't well-formed.
 */
export function parseApiKey(token: string): ParsedApiKey | null {
    const match = TOKEN_PATTERN.exec(token);
    if (!match) return null;
    return { token, lookup: match[1]! };
}

/** Encodes bytes as unpadded base64url. */
function toBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}
