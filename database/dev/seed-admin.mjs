// Seeds an admin test account into a LOCAL database for developing the login flow.
//
//     node database/dev/seed-admin.mjs              # ready to sign in: no password reset pending
//     node database/dev/seed-admin.mjs --temporary  # forces the account-setup flow (reset, then enroll)
//
// Username `test`, password `password`, role `sudoer`. Rerunning resets the password, the
// failed-attempt counter and any lock, and revokes the account's sessions; passkeys are kept.
//
// The hash matches `hashPassword` in apps/api-worker/src/v2/admin/lib/password.ts:
// scrypt (N=2^16, r=8, p=2, 16-byte salt, 64-byte key) over the NFKC-normalized password,
//     $scrypt$ln=16,r=8,p=2$<salt>$<hash>      (salt and hash are padded base64)
// Keep the settings in step with the SCRYPT_* constants in apps/api-worker/src/v2/admin/constants.ts.
// The API refuses to verify hashes that need more than SCRYPT_MAX_MEMORY (96 MiB).
import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { connectDatabase } from '../pg-client.mjs';

const LOCAL_URL = 'postgresql://sedaia:sedaia_dev@127.0.0.1:5432/sedaia';
const USERNAME = 'test';
const PASSWORD = 'password';
const DISPLAY_NAME = 'Test User';
const ROLE = 'sudoer';

const url = process.env.DATABASE_URL ?? LOCAL_URL;
const host = new URL(url).hostname;
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
    throw new Error(`Refusing to seed a non-local database (${host})`);
}
const temporary = process.argv.includes('--temporary');

async function hashPassword(password) {
    const ln = 16; // SCRYPT_LOG_N
    const r = 8; // SCRYPT_R
    const p = 2; // SCRYPT_P
    const salt = randomBytes(16); // SCRYPT_SALT_LENGTH
    // scrypt needs about 128 * N * r bytes (64 MiB here), above Node's 32 MiB default.
    const key = await promisify(scrypt)(password.normalize('NFKC'), salt, 64, {
        N: 2 ** ln,
        r,
        p,
        maxmem: 96 * 1024 * 1024, // SCRYPT_MAX_MEMORY
    });
    return `$scrypt$ln=${ln},r=${r},p=${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

const sql = await connectDatabase(url);
try {
    const passwordHash = await hashPassword(PASSWORD);
    const [user] = await sql.transaction(async ({ query }) => {
        const rows = await query(
            `INSERT INTO admin.users
                 (username, display_name, password_hash, role, webauthn_user_handle,
                  password_reset_required, password_expires_at)
             VALUES ($1, $2, $3, $4::admin.role, $5, $6,
                     CASE WHEN $6 THEN now() + interval '24 hours' END)
             ON CONFLICT (username) DO UPDATE
             SET password_hash = EXCLUDED.password_hash,
                 password_reset_required = EXCLUDED.password_reset_required,
                 password_expires_at = EXCLUDED.password_expires_at,
                 failed_attempts = 0,
                 locked_until = NULL,
                 disabled_at = NULL
             RETURNING id, (xmax = 0) AS created`,
            [
                USERNAME,
                DISPLAY_NAME,
                passwordHash,
                ROLE,
                randomBytes(64),
                temporary,
            ],
        );
        await query(
            `UPDATE admin.sessions SET revoked_at = now()
             WHERE user_id = $1 AND revoked_at IS NULL`,
            [rows[0].id],
        );
        return rows;
    });
    const [{ count }] = await sql.query(
        'SELECT count(*)::int AS count FROM admin.passkeys WHERE user_id = $1',
        [user.id],
    );
    console.log(
        `${user.created ? 'Created' : 'Reset'} ${ROLE} "${USERNAME}" / "${PASSWORD}" (${user.id})`,
    );
    console.log(
        temporary
            ? 'Temporary password: signing in starts account setup (expires in 24 hours).'
            : 'No password reset pending.',
    );
    console.log(`Passkeys registered: ${count}`);
} finally {
    await sql.close();
}
