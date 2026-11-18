import { createRouter } from '../../lib/router.ts';
import { setSignedCookie, getSignedCookie, getCookie } from 'hono/cookie';
import { useDatabase } from '../../lib/database';

const testUser = { username: 'Sakura', password: 'password' };

export const submit = createRouter();

submit.get('/', (c) => c.text('Testing'));

// Username & Password Challenge
submit.post('/login', async (c) => {
    const { username, password } = await c.req
        .json()
        .catch(() => ({ username: undefined, password: undefined }));

    const ok = username === testUser.username && password === testUser.password;
    if (!ok) return c.json({ error: 'Invalid credentials ' }, 401);

    // Generate and set a signed temporary cookie
    const secret = 'Make-This-an-Environment-Variable-Not-An-Inlined-String';

    // Connect to SQL database
    const db = await useDatabase(c);
    const { rows } = await db.query<{ some_column: string }>({
        text: 'SELECT ... WHERE x = $1',
        values: [x],
    });

    /* TODO: Database will write to admin.sessions stage,
        which takes 'password_verified' for the first step
        and 'authenticated` for after the passkey is confirmed
        */


    const tempCredential = await setSignedCookie(
        c,
        'challenge-mfa',
        username, // TODO: Replace with session token
        secret,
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
