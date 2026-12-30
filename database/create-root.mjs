// Creates the admin panel's first account: the only one with role `root`. Run it once per
// database, after the migrations and before the first sign-in.
//
//     DATABASE_URL=... node database/create-root.mjs --username NAME --display-name "NAME" --approved create
//     DATABASE_URL=... node database/create-root.mjs --reissue --approved create
//
// It prints a random temporary password once. Signing in with it within 24 hours starts account
// setup: a new password, then a passkey. It refuses when a root account already exists.
//
// `--reissue` replaces a temporary password that expired or was lost. It works only until the
// account's password has been changed, so it can't take over an account in use.
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { hashPassword, temporaryPassword } from './passwords.mjs';
import { connectDatabase } from './pg-client.mjs';

// TEMPORARY_PASSWORD_LIFETIME_MINUTES in services/api-worker/src/v2/admin/constants.ts
const LIFETIME_HOURS = 24;

const { values: options } = parseArgs({
    options: {
        username: { type: 'string' },
        'display-name': { type: 'string' },
        reissue: { type: 'boolean', default: false },
        approved: { type: 'string' },
    },
});

/** Stops with a message instead of a stack trace: a refusal, not a crash. */
class Refusal extends Error {}

/** Creates the root account and answers its row. */
async function create(query, passwordHash) {
    const username = options.username.toLowerCase();
    const [existing] = await query(
        `SELECT username, role FROM admin.users WHERE role = 'root' OR username = $1
         ORDER BY role = 'root' DESC`,
        [username],
    );
    if (existing?.role === 'root')
        throw new Refusal(
            `A root account already exists ("${existing.username}")`,
        );
    if (existing) throw new Refusal(`The username "${username}" is taken`);

    // password_reset_required defaults to true
    const [user] = await query(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle, password_expires_at)
         VALUES ($1, $2, $3, 'root', $4, now() + make_interval(hours => $5))
         RETURNING id, username, password_expires_at`,
        [
            username,
            options['display-name'].trim(),
            passwordHash,
            randomBytes(64),
            LIFETIME_HOURS,
        ],
    );
    return user;
}

/** Replaces the temporary password of a root account that was never set up. */
async function reissue(query, passwordHash) {
    const [root] = await query(
        `SELECT id, disabled_at IS NOT NULL AS disabled,
                password_reset_required
                    AND NOT EXISTS (SELECT FROM admin.passkeys WHERE user_id = users.id) AS unused
         FROM admin.users WHERE role = 'root' FOR UPDATE`,
    );
    if (!root) throw new Refusal('There is no root account to reissue');
    if (root.disabled) throw new Refusal('The root account is disabled');
    if (!root.unused)
        throw new Refusal('The root account has already been set up');

    const [user] = await query(
        `UPDATE admin.users
         SET password_hash = $2, password_expires_at = now() + make_interval(hours => $3),
             failed_attempts = 0, locked_until = NULL
         WHERE id = $1
         RETURNING id, username, password_expires_at`,
        [root.id, passwordHash, LIFETIME_HOURS],
    );
    await query(
        `UPDATE admin.sessions SET revoked_at = now()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [root.id],
    );
    return user;
}

function checkOptions() {
    if (!process.env.DATABASE_URL)
        throw new Refusal('DATABASE_URL is required');
    if (options.approved !== 'create')
        throw new Refusal('Explicit --approved create is required');
    if (options.reissue) {
        if (options.username !== undefined || options['display-name'])
            throw new Refusal('--reissue takes no username or display name');
        return;
    }
    if (!/^[^\s\p{C}]{1,64}$/u.test(options.username ?? ''))
        throw new Refusal('--username needs 1 to 64 characters and no spaces');
    const nameLength = [...(options['display-name'] ?? '').trim()].length;
    if (nameLength < 1 || nameLength > 100)
        throw new Refusal('--display-name needs 1 to 100 characters');
}

async function main() {
    checkOptions();
    const password = temporaryPassword();
    const passwordHash = await hashPassword(password);
    const { host, pathname } = new URL(process.env.DATABASE_URL);

    const sql = await connectDatabase(process.env.DATABASE_URL);
    let user;
    try {
        user = await sql.transaction(async ({ query }) => {
            const [{ migrated }] = await query(
                "SELECT to_regclass('admin.users') IS NOT NULL AS migrated",
            );
            if (!migrated)
                throw new Refusal(
                    'The admin tables are missing; apply the migrations first',
                );
            const row = await (options.reissue ? reissue : create)(
                query,
                passwordHash,
            );
            await query(
                `INSERT INTO admin.audit_log (user_id, username, action, result, details)
                 VALUES ($1, $2, $3, 'success', '{"role": "root", "source": "create-root.mjs"}')`,
                [
                    row.id,
                    row.username,
                    options.reissue ? 'user.reissue_password' : 'user.create',
                ],
            );
            return row;
        });
    } finally {
        await sql.close();
    }

    // Only once it's committed, so a password shown is one that works
    console.log(
        `${options.reissue ? 'Reissued the password of' : 'Created'} root "${user.username}" on ${host}${pathname}`,
    );
    console.log(`Temporary password: ${password}`);
    console.log(
        `It is not shown again. Sign in before ${user.password_expires_at.toLocaleString()} to set up the account.`,
    );
}

try {
    await main();
} catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error(error.message);
    process.exitCode = 1;
}
