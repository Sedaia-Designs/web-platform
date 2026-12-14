// Seeds an admin test account into a LOCAL database for developing the login flow.
//
//     node database/dev/seed-admin.mjs              # ready to sign in: no password reset pending
//     node database/dev/seed-admin.mjs --temporary  # forces the account-setup flow (reset, then enroll)
//
// Username `test`, password `password`, role `sudoer`. Rerunning resets the password, the
// failed-attempt counter and any lock, and revokes the account's sessions; passkeys are kept.
//
// It also upserts three CI keys on project `sakura-character-rig` (an unused `draft` key, a used
// `publish` key and a revoked `draft` key restricted to `beta`) and prints their fixed dev-only
// tokens. Rerunning restores each key's state. The secret_hash is the SHA-256 of the whole token
// as UTF-8, like `hashToken` in apps/api-worker/src/v2/admin/lib/tokens.ts.
//
// The hash matches `hashPassword` in apps/api-worker/src/v2/admin/lib/password.ts:
// scrypt (N=2^16, r=8, p=2, 16-byte salt, 64-byte key) over the NFKC-normalized password,
//     $scrypt$ln=16,r=8,p=2$<salt>$<hash>      (salt and hash are padded base64)
// Keep the settings in step with the SCRYPT_* constants in apps/api-worker/src/v2/admin/constants.ts.
// The API refuses to verify hashes that need more than SCRYPT_MAX_MEMORY (96 MiB).
import { createHash, randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { connectDatabase } from '../pg-client.mjs';

const LOCAL_URL = 'postgresql://sedaia:sedaia_dev@127.0.0.1:5432/sedaia';
const USERNAME = 'test';
const PASSWORD = 'password';
const DISPLAY_NAME = 'Test User';
const ROLE = 'sudoer';

const KEY_PROJECT = 'sakura-character-rig';
const KEY_EXPIRY_DAYS = 90;
// Fixed dev-only tokens: sedaia_ci_<12 chars of [a-z2-7]>_<43-char base64url>.
const DEV_KEYS = [
    {
        name: 'Dev unused',
        state: 'unused',
        scope: 'draft',
        branches: [],
        token: 'sedaia_ci_devunused222_E-7seNBTsjBKnqfgWoAzk2FtYENxF7AkHdCCUV0NwMQ',
    },
    {
        name: 'Dev used',
        state: 'used',
        scope: 'publish',
        branches: [],
        token: 'sedaia_ci_devusedkey22_RLeDw59zayhMGzKqKVmRkiwPRiwNMgMC4EJeRPxjErs',
    },
    {
        name: 'Dev revoked',
        state: 'revoked',
        scope: 'draft',
        branches: ['beta'],
        token: 'sedaia_ci_devrevoked22_RmCK_jAanpupHqlYJPUW0XpEkfMcaUYcw673VBMCeLg',
    },
];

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

    for (const key of DEV_KEYS) {
        const [, lookup, secret] =
            /^sedaia_ci_([a-z2-7]{12})_([A-Za-z0-9_-]{43})$/.exec(key.token) ??
            [];
        if (!secret) throw new Error(`Malformed dev token for "${key.name}"`);
        const rows = await sql.query(
            `INSERT INTO admin.api_keys
                 (lookup, secret_hash, project_id, name, scope, branches, created_by, created_at,
                  expires_at, last_used_at, last_used_ip, revoked_at, revoked_by)
             SELECT $1, $2, p.id, $3, $4::admin.api_key_scope, $5::text[], $6, now() - interval '1 day',
                    now() + make_interval(days => $7::int),
                    CASE WHEN $8 = 'used' THEN now() - interval '1 hour' END,
                    CASE WHEN $8 = 'used' THEN '127.0.0.1'::inet END,
                    CASE WHEN $8 = 'revoked' THEN now() END,
                    CASE WHEN $8 = 'revoked' THEN $6::uuid END
             FROM release_projects p WHERE p.slug = $9
             ON CONFLICT (lookup) DO UPDATE
             SET secret_hash = EXCLUDED.secret_hash,
                 project_id = EXCLUDED.project_id,
                 name = EXCLUDED.name,
                 scope = EXCLUDED.scope,
                 branches = EXCLUDED.branches,
                 created_by = EXCLUDED.created_by,
                 created_at = EXCLUDED.created_at,
                 expires_at = EXCLUDED.expires_at,
                 last_used_at = EXCLUDED.last_used_at,
                 last_used_ip = EXCLUDED.last_used_ip,
                 revoked_at = EXCLUDED.revoked_at,
                 revoked_by = EXCLUDED.revoked_by
             RETURNING id`,
            [
                lookup,
                createHash('sha256').update(key.token, 'utf8').digest(),
                key.name,
                key.scope,
                key.branches,
                user.id,
                KEY_EXPIRY_DAYS,
                key.state,
                KEY_PROJECT,
            ],
        );
        if (rows.length === 0)
            throw new Error(
                `Project "${KEY_PROJECT}" not found; apply the migrations first`,
            );
        console.log(
            `CI key "${key.name}" (${key.state}, ${key.scope}): ${key.token}`,
        );
    }
} finally {
    await sql.close();
}
