import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

/**
 * scrypt settings, in step with the SCRYPT_* constants in
 * services/api-worker/src/v2/admin/constants.ts (passwords.test.mjs compares them).
 */
export const SCRYPT = {
    logN: 16,
    r: 8,
    p: 2,
    saltLength: 16,
    keyLength: 64,
    // scrypt needs about 128 * N * r bytes (64 MiB here), above Node's 32 MiB default
    maxMemory: 96 * 1024 * 1024,
};

/**
 * Hashes an admin panel password the way `hashPassword` in
 * services/api-worker/src/v2/admin/lib/password.ts does: scrypt over the NFKC-normalized password, as
 * `$scrypt$ln=16,r=8,p=2$<salt>$<hash>` with padded base64.
 */
export async function hashPassword(password) {
    const { logN, r, p, saltLength, keyLength, maxMemory } = SCRYPT;
    const salt = randomBytes(saltLength);
    const key = await promisify(scrypt)(
        password.normalize('NFKC'),
        salt,
        keyLength,
        { N: 2 ** logN, r, p, maxmem: maxMemory },
    );
    return `$scrypt$ln=${logN},r=${r},p=${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** A random temporary password: 24 URL-safe characters, 144 bits. */
export function temporaryPassword() {
    return randomBytes(18).toString('base64url');
}
