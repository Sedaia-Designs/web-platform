import { createRouter } from '~/lib/router';
import {
    getUser,
    useAdminDatabase,
    verifyPassword,
    InvalidAttempt,
    newSessionToken,
    createSession,
    requestMeta,
    setSessionCookie,
    preLoginExpiry,
    resetFailedLogins,
    hasPasskey,
} from '~/v2/admin/lib';
import { PASSWORD_MAX_LENGTH } from './constants.ts';

export const submit = createRouter();

submit.get('/', (c) => c.text('Testing'));

// Username & Password Challenge
submit.post('/login', async (c) => {
    // Extract constants from the request
    const { username, password } = await c.req
        .json()
        .catch(() => ({ username: undefined, password: undefined }));
    const metadata = requestMeta(c);

    // Ensure username and password are strings
    if (typeof username !== 'string' || typeof password !== 'string')
        return new InvalidAttempt(c).withHaze(password).respond();

    // Validate password length
    if ([...password].length > PASSWORD_MAX_LENGTH)
        return new InvalidAttempt(c).withHaze(password).respond();

    // Establish database connection and retrieve User Profile
    const db = await useAdminDatabase(c);
    const user = await getUser(db, username);

    // Ensure user exists
    if (!user) return new InvalidAttempt(c).withHaze(password).respond();

    // Ensure user is not locked, this must come before password verification
    if (user.locked) return new InvalidAttempt(c).withHaze(password).respond();


    // Ensure user is not disabled or password expired
    if (user.disabled)
        return new InvalidAttempt(c).withHaze(password).respond();

    if (user.password_expired)
        return new InvalidAttempt(
            c,
            'Password expired, please contact the Administrator',
        ).respond();

    // Verify password
    const validPassword = await verifyPassword(password, user.password_hash);
    if (!validPassword)
        return new InvalidAttempt(c).withProfile(db, user.id).respond();

    // Create the session
    const tokenHash = await newSessionToken();
    await createSession(
        db,
        tokenHash.hash,
        user.id,
        metadata.ip,
        metadata.userAgent,
    );
    setSessionCookie(c, tokenHash.token, preLoginExpiry());

    // Reset failed logins
    await resetFailedLogins(db, user.id);

    // Force user to reset password
    if (user.password_reset_required) return c.json({ next: 'password-reset' });

    // Force user to enroll passkey
    if (await hasPasskey(db, user.id))
        return c.json({ next: 'enroll-passkey' });

    // Return the next challenge step
    return c.json({ next: 'check-passkey' });
});

// Passkey mfa auth
// TEST STUB (AI-written, temporary): stands in for the passkey check so the frontend flow can be wired up.
// Send { "code": "123456" } to pass; anything else returns 401.
submit.post('/mfa-check', async (c) => {
    const { mfaToken: mfaToken } = await c.req
        .json<{ mfaToken?: string }>()
        .catch(() => ({ mfaToken: undefined }));

    if (mfaToken !== '123456')
        return c.json({ error: 'Invalid MFA code' }, 401);

    return c.json({ authenticated: true });
});
