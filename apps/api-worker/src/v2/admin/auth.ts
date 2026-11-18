import { createRouter } from '~/lib/router';
import { setSignedCookie } from 'hono/cookie';
import {
    getCookieSecret,
    getUser,
    useAdminDatabase,
    verifyPassword,
    InvalidAttempt,
} from '~/v2/admin/lib';
import { PASSWORD_MAX_LENGTH } from './constants.ts';

export const submit = createRouter();

submit.get('/', (c) => c.text('Testing'));

// Username & Password Challenge
submit.post('/login', async (c) => {
    const { username, password } = await c.req
        .json()
        .catch(() => ({ username: undefined, password: undefined }));

    const db = await useAdminDatabase(c);
    if (!username || !password)
        return new InvalidAttempt(c).withHaze(password).respond();

    if ([...password].length > PASSWORD_MAX_LENGTH)
        return new InvalidAttempt(c).withHaze(password).respond();

    // Generate and set a signed temporary cookie
    const user = await getUser(db, username);
    if (!user) return new InvalidAttempt(c).withHaze(password).respond();

    const validPassword = await verifyPassword(password, user.password_hash);
    if (!validPassword)
        return new InvalidAttempt(c).withProfile(db, user.id).respond();

    const tempCredential = await setSignedCookie(
        c,
        'challenge-mfa',
        username, // TODO: Replace with session token
        getCookieSecret(c),
        {
            path: '',
            httpOnly: true,
            secure: true,
            prefix: 'host',
        },
    );

    return c.json({ next: 'mfa-check' });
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
