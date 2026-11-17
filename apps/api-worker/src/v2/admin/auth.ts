import { createRouter } from '../../lib/router.ts';
import { setSignedCookie, getSignedCookie, getCookie } from 'hono/cookie';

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

    const tempCredential = setSignedCookie(
        c,
        'challenge-mfa',
        username,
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
