// Mounted by account/index.ts, which applies requireSession() and the rate limit.
// region Imports
import type { AccountPasskey } from '@sedaia/types/api/v2/responses';
import {
    generateRegistrationOptions,
    type AuthenticatorTransport,
    type RegistrationResponseJSON,
    verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { createRouter } from '~/lib/router.ts';
import {
    clearChallengeOnFailure,
    consumeChallenge,
    deletePasskey,
    getAccountPasskey,
    getNoticeRecipient,
    getPendingChallenge,
    getUser,
    getWebAuthnConfig,
    insertPasskey,
    InvalidAttempt,
    listAccountPasskeys,
    lockAccountPasskeys,
    passkeyAddedEmail,
    passkeyRemovedEmail,
    renamePasskey,
    requireDangerConfirmed,
    saveChallenge,
    transaction,
    useAdminDatabase,
    type PasskeySummaryRow,
} from '~/v2/admin/lib';
import {
    ACCOUNT_BODY_MAX_BYTES,
    ACCOUNT_PASSKEYS_MAX,
    PASSKEY_BODY_MAX_BYTES,
    PASSKEY_NICKNAME_MAX_LENGTH,
    REGISTRATION_CHALLENGE_PREFIX,
} from '~/v2/admin/constants.ts';
import {
    auditAccount,
    limitBody,
    notifyAccount,
    readFields,
    readName,
    refuse,
    toPasskey,
} from './shared';
// endregion

/**
 * The signed-in user's passkeys, under `/v2/admin/account/passkeys`.
 *
 * - `GET /`: every passkey, oldest first, as {@link AccountPasskey}s
 * - `POST /options`: the options for `startRegistration()`. Needs a password confirmation
 *   (`requireDangerConfirmed`), so a stolen session alone can't add a key.
 * - `POST /verify`: `{ credential, nickname? }`, the browser's answer; saves the passkey and
 *   answers it
 * - `PATCH /{id}`: `{ nickname }` (`null` or `''` clears it); answers the passkey
 * - `DELETE /{id}`: removes it, behind a password confirmation; answers 204. Refused with 409
 *   for the account's last passkey, and for a sudoer's or root's last device-bound one, which
 *   their step-up needs.
 */
export const passkeys = createRouter();

/** The nickname field of a request: `null` for none, or `undefined` when it is invalid. */
function readNickname(value: unknown): string | null | undefined {
    if (value === undefined || value === null) return null;
    const name = readName(value, PASSKEY_NICKNAME_MAX_LENGTH);
    return name === '' ? null : name;
}

const NICKNAME_RULE = `A passkey name takes up to ${PASSKEY_NICKNAME_MAX_LENGTH} characters`;

// region List
passkeys.get('/', async (c) => {
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const rows = await listAccountPasskeys(db, session.user_id);
    return c.json<AccountPasskey[]>(rows.map(toPasskey));
});
// endregion

// region Registration options
passkeys.post('/options', requireDangerConfirmed(), async (c) => {
    // region Request Info
    const { session, hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'account.passkey.options');
    // endregion
    // region Load User and Passkeys
    const user = await getUser(db, session.username);
    if (user === null) return new InvalidAttempt(c).respond();

    const existing = await listAccountPasskeys(db, user.id);
    if (existing.length >= ACCOUNT_PASSKEYS_MAX) {
        await audit.record('denied', { reason: 'too_many_passkeys' });
        return refuse(
            c,
            `An account can have at most ${ACCOUNT_PASSKEYS_MAX} passkeys`,
            409,
        );
    }
    // endregion
    // region Build Options
    const rp = getWebAuthnConfig(c.env);
    const options = await generateRegistrationOptions({
        rpName: rp.rpName,
        rpID: rp.rpID,
        userName: user.username,
        userDisplayName: user.display_name,
        userID: new Uint8Array(user.webauthn_user_handle),
        attestationType: 'none',
        // The browser refuses an authenticator that already holds one of these
        excludeCredentials: existing.map((p) => ({
            id: p.credential_id,
            transports: p.transports as AuthenticatorTransport[],
        })),
        authenticatorSelection: {
            residentKey: 'preferred',
            userVerification: 'required',
        },
    });

    // Marked, so the step-up's verify can't finish with it, nor this route's with theirs
    const saved = await saveChallenge(
        db,
        hash,
        `${REGISTRATION_CHALLENGE_PREFIX}${options.challenge}`,
        'authenticated',
    );
    if (saved === null) {
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: 'session_invalid',
        });
    }

    await audit.success();
    return c.json(options);
    // endregion
});
// endregion

// region Registration verify
passkeys.post(
    '/verify',
    // A failed verify uses up the challenge
    clearChallengeOnFailure('authenticated'),
    limitBody(PASSKEY_BODY_MAX_BYTES),
    async (c) => {
        // region Request Info
        const { session, hash } = c.get('adminSession')!;
        const { credential, nickname: rawNickname } = await readFields(c);
        const db = await useAdminDatabase(c);
        const audit = await auditAccount(c, 'account.passkey.add');
        // endregion
        // region Validate Request
        if (typeof credential !== 'object' || credential === null) {
            return audit.fail(
                'failure',
                new InvalidAttempt(c, 'Malformed request', 400),
                { reason: 'malformed_request' },
            );
        }
        const nickname = readNickname(rawNickname);
        if (nickname === undefined) {
            await audit.record('failure', { reason: 'invalid_nickname' });
            return refuse(c, NICKNAME_RULE, 400);
        }
        // endregion
        // region Load Challenge
        // Only a challenge from /options counts; one from the step-up has no mark
        const pending = await getPendingChallenge(db, hash, 'authenticated');
        if (
            pending === null ||
            !pending.pending_challenge.startsWith(REGISTRATION_CHALLENGE_PREFIX)
        ) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'no_challenge',
            });
        }
        const challenge = pending.pending_challenge.slice(
            REGISTRATION_CHALLENGE_PREFIX.length,
        );
        // endregion
        // region Verify
        const rp = getWebAuthnConfig(c.env);

        // verifyRegistrationResponse throws on most failures; the error goes to the audit
        // log, and the client only gets InvalidAttempt
        let info;
        try {
            const verify = await verifyRegistrationResponse({
                response: credential as RegistrationResponseJSON,
                expectedChallenge: challenge,
                expectedOrigin: rp.origin,
                expectedRPID: rp.rpID,
                requireUserVerification: true,
            });
            if (!verify.verified) throw new Error('Registration not verified');
            info = verify.registrationInfo;
        } catch (error) {
            return audit.fail('denied', new InvalidAttempt(c), {
                reason: 'verification_failed',
                error: error instanceof Error ? error.message : String(error),
            });
        }
        // endregion
        // region Save Passkey
        // Taken from the verified result, never the request body. The BE flag
        // (multiDevice), not BS (credentialBackedUp), which can change.
        const credentialId = info.credential.id;
        const backupEligible = info.credentialDeviceType === 'multiDevice';
        const recipient = await getNoticeRecipient(db, session.user_id);

        let saved: PasskeySummaryRow | 'full' | null;
        try {
            saved = await transaction(db, async () => {
                // Use the challenge up first, so a concurrent verify gets null and saves nothing
                if (
                    !(await consumeChallenge(
                        db,
                        hash,
                        pending.pending_challenge,
                    ))
                ) {
                    return null;
                }
                // Locked, so two registrations at once can't pass the limit together
                const existing = await lockAccountPasskeys(db, session.user_id);
                if (existing.length >= ACCOUNT_PASSKEYS_MAX) return 'full';

                await insertPasskey(db, {
                    credentialId,
                    userId: session.user_id,
                    publicKeyCose: info.credential.publicKey,
                    signCount: info.credential.counter,
                    transports: info.credential.transports ?? [],
                    backupEligible,
                    nickname,
                });
                await audit.success({ credentialId, backupEligible });
                const row = await getAccountPasskey(
                    db,
                    session.user_id,
                    credentialId,
                );
                if (row === null) throw new Error('The new passkey is missing');
                return row;
            });
        } catch (error) {
            // credential_id is the primary key: the key is already registered, here or by
            // another user
            if ((error as { code?: unknown }).code === '23505') {
                await audit.record('denied', { reason: 'credential_taken' });
                return refuse(c, 'This passkey is already registered', 409);
            }
            throw error;
        }
        if (saved === 'full') {
            await audit.record('denied', { reason: 'too_many_passkeys' });
            return refuse(
                c,
                `An account can have at most ${ACCOUNT_PASSKEYS_MAX} passkeys`,
                409,
            );
        }
        if (saved === null) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'challenge_used',
            });
        }

        notifyAccount(c, recipient, 'passkey-added', (username) =>
            passkeyAddedEmail({
                username,
                deviceBound: !backupEligible,
                at: new Date(),
            }),
        );
        return c.json<AccountPasskey>(toPasskey(saved), 201);
        // endregion
    },
);
// endregion

// region Rename
passkeys.patch('/:id', limitBody(ACCOUNT_BODY_MAX_BYTES), async (c) => {
    const { session } = c.get('adminSession')!;
    const id = c.req.param('id');
    const fields = await readFields(c);
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'account.passkey.rename');

    const nickname = readNickname(fields.nickname);
    if (nickname === undefined) {
        await audit.record('failure', { reason: 'invalid_nickname' });
        return refuse(c, NICKNAME_RULE, 400);
    }

    const row = await transaction(db, async () => {
        const renamed = await renamePasskey(db, session.user_id, id, nickname);
        if (renamed !== null) await audit.success({ credentialId: id });
        return renamed;
    });
    if (row === null) return refuse(c, 'No such passkey', 404);
    return c.json<AccountPasskey>(toPasskey(row));
});
// endregion

// region Remove
/** Thrown inside the removal transaction to roll it back and refuse with `status`. */
class RemovalRefused extends Error {
    constructor(
        readonly reason: string,
        readonly status: 404 | 409,
        message: string,
    ) {
        super(message);
    }
}

passkeys.delete('/:id', requireDangerConfirmed(), async (c) => {
    const { session } = c.get('adminSession')!;
    const id = c.req.param('id');
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'account.passkey.remove');
    const recipient = await getNoticeRecipient(db, session.user_id);

    let deviceBound: boolean;
    try {
        deviceBound = await transaction(db, async () => {
            // Locked, so two removals at once can't both pass the checks below
            const keys = await lockAccountPasskeys(db, session.user_id);
            const target = keys.find((key) => key.credential_id === id);
            if (target === undefined) {
                throw new RemovalRefused(
                    'unknown_passkey',
                    404,
                    'No such passkey',
                );
            }

            const rest = keys.filter((key) => key !== target);
            if (rest.length === 0) {
                throw new RemovalRefused(
                    'last_passkey',
                    409,
                    'Add another passkey before removing your only one',
                );
            }
            // The step-up only takes device-bound keys, and sudoers and root need it
            if (
                session.role !== 'user' &&
                !target.backup_eligible &&
                rest.every((key) => key.backup_eligible)
            ) {
                throw new RemovalRefused(
                    'last_device_bound',
                    409,
                    'Your role needs a security key for its step-up. Add another one first',
                );
            }

            await deletePasskey(db, session.user_id, id);
            await audit.success({ credentialId: id });
            return !target.backup_eligible;
        });
    } catch (error) {
        if (!(error instanceof RemovalRefused)) throw error;
        await audit.record('denied', {
            reason: error.reason,
            credentialId: id,
        });
        return refuse(c, error.message, error.status);
    }

    notifyAccount(c, recipient, 'passkey-removed', (username) =>
        passkeyRemovedEmail({ username, deviceBound, at: new Date() }),
    );
    return c.body(null, 204);
});
// endregion
