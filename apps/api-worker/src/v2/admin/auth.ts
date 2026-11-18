import { createRouter } from '~/lib/router';
import { setSignedCookie, getSignedCookie, getCookie } from 'hono/cookie';
import {
    getCookieSecret,
    getUser,
    hashPassword,
    useAdminDatabase,
    verifyPassword,
} from '~/v2/admin/lib';

export const submit = createRouter();

submit.get('/', (c) => c.text('Testing'));

// Username & Password Challenge
submit.post('/login', async (c) => {
    const { username, password } = await c.req
        .json()
        .catch(() => ({ username: undefined, password: undefined }));

    // Generate and set a signed temporary cookie

    const db = await useAdminDatabase(c);
    const user = await getUser(db, username);
    if (!user) return c.json({ error: 'Invalid credentials ' }, 401);

    const validPassword = await verifyPassword(password, user?.password_hash);
    if (!validPassword) return c.json({ error: 'Invalid credentials ' }, 401);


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
