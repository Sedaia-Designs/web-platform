// Specs for the account emails.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    type AccountEmail,
    auditEntryLink,
    entryReportedEmail,
    escapeHtml,
    inviteEmail,
    inviteLink,
    passkeyAddedEmail,
    passkeyRemovedEmail,
    passwordChangedEmail,
    sendAccountEmail,
    sessionsSignedOutEmail,
} from './email';

const TOKEN = 'invite-token-K3xq9_secret';
const TO = 'recipient@example.com';
const LINK = `https://admin.sedaia-designs.org/invite#${TOKEN}`;
const MESSAGE: AccountEmail = {
    subject: 'Subject line',
    text: `Body text with ${LINK}`,
    html: `<p>Body html with ${LINK}</p>`,
};

const send = vi.fn();
const env = {
    EMAIL: { send } as unknown as SendEmail,
    EMAIL_FROM: 'accounts@noreply.sedaia-designs.org',
};

describe('sendAccountEmail', () => {
    const methods = ['error', 'log', 'warn', 'info', 'debug'] as const;
    let spies: ReturnType<typeof vi.spyOn>[];

    beforeEach(() => {
        send.mockReset();
        spies = methods.map((method) =>
            vi.spyOn(console, method).mockImplementation(() => {}),
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const logged = () => spies.flatMap((spy) => spy.mock.calls);

    it('sends the message from the named sender and returns its id', async () => {
        send.mockResolvedValue({ messageId: 'message-1' });

        await expect(
            sendAccountEmail(env, TO, 'invite', MESSAGE),
        ).resolves.toEqual({ sent: true, messageId: 'message-1' });
        expect(send.mock.calls).toEqual([
            [
                {
                    to: TO,
                    from: {
                        email: 'accounts@noreply.sedaia-designs.org',
                        name: 'Sedaia Designs Admin',
                    },
                    subject: 'Subject line',
                    text: `Body text with ${LINK}`,
                    html: `<p>Body html with ${LINK}</p>`,
                },
            ],
        ]);
        expect(logged()).toEqual([]);
    });

    it('logs only the kind and code of a failed send', async () => {
        const echo = `refused ${TO}: ${MESSAGE.text} token ${TOKEN}`;
        send.mockRejectedValue(
            Object.assign(new Error(echo), {
                code: 'E_RATE_LIMIT_EXCEEDED',
            }),
        );

        await expect(
            sendAccountEmail(env, TO, 'invite', MESSAGE),
        ).resolves.toEqual({ sent: false, code: 'E_RATE_LIMIT_EXCEEDED' });

        expect(logged()).toEqual([
            ['Could not send the invite email (E_RATE_LIMIT_EXCEEDED)'],
        ]);
        const output = logged().flat().map(String).join('\n');
        for (const secret of [TOKEN, TO, MESSAGE.subject, 'Body text']) {
            expect(output).not.toContain(secret);
        }
    });

    it.each([
        ['an error with no code', new Error(`failed for ${TOKEN}`)],
        ['a string', `failed for ${TOKEN}`],
        ['a non-string code', { code: 500, message: TOKEN }],
        ['a code that is not an error code', { code: `bad ${TOKEN}` }],
        ['null', null],
        ['undefined', undefined],
    ])('reports %s as unknown', async (_name, thrown) => {
        send.mockRejectedValue(thrown);

        await expect(
            sendAccountEmail(env, TO, 'passkey-added', MESSAGE),
        ).resolves.toEqual({ sent: false, code: 'unknown' });
        expect(logged()).toEqual([
            ['Could not send the passkey-added email (unknown)'],
        ]);
    });

    it('does not throw when send throws synchronously', async () => {
        send.mockImplementation(() => {
            throw new Error(TOKEN);
        });

        await expect(
            sendAccountEmail(env, TO, 'password-changed', MESSAGE),
        ).resolves.toEqual({ sent: false, code: 'unknown' });
    });
});

describe('inviteLink', () => {
    const webAuthnEnv = {
        WEBAUTHN_RP_ID: 'localhost',
        WEBAUTHN_ORIGIN: 'http://localhost:3004',
        WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
    };

    it('puts the token only in the fragment, on the configured origin', () => {
        const link = inviteLink(webAuthnEnv, TOKEN);
        const url = new URL(link);

        expect(link).toBe(`http://localhost:3004/invite#${TOKEN}`);
        expect(url.origin).toBe('http://localhost:3004');
        expect(url.pathname).toBe('/invite');
        expect(url.search).toBe('');
        expect(url.hash).toBe(`#${TOKEN}`);
    });

    it('refuses a misconfigured origin', () => {
        expect(() =>
            inviteLink({ ...webAuthnEnv, WEBAUTHN_ORIGIN: '' }, TOKEN),
        ).toThrow('WEBAUTHN_ORIGIN');
    });
});

describe('templates', () => {
    const hostile = `<script>&"'`;
    const escaped = '&lt;script&gt;&amp;&quot;&#39;';
    const at = new Date('2026-12-25T15:04:00Z');
    const when = 'Fri, 25 Dec 2026 15:04:00 GMT';

    const notices = [
        [
            'passkey added',
            passkeyAddedEmail({ username: hostile, deviceBound: true, at }),
            'added',
            1,
        ],
        [
            'passkey removed',
            passkeyRemovedEmail({
                username: hostile,
                deviceBound: false,
                at,
            }),
            'removed',
            1,
        ],
        [
            'password changed',
            passwordChangedEmail({ username: hostile, at }),
            'changed',
            1,
        ],
        [
            'sessions signed out',
            sessionsSignedOutEmail({ username: hostile, at }),
            'signed out',
            1,
        ],
    ] as const;

    const invite = inviteEmail({
        username: hostile,
        inviter: hostile,
        link: LINK,
        expiresAt: at,
    });

    it('escapes every character that matters in HTML', () => {
        expect(escapeHtml(`a ${hostile} b`)).toBe(`a ${escaped} b`);
    });

    it.each(notices)(
        'the %s notice escapes the HTML, not the text',
        (_name, email, change, values) => {
            expect(email.html.split(escaped)).toHaveLength(values + 1);
            expect(email.html).not.toContain('<script>');
            expect(email.text.split(hostile)).toHaveLength(values + 1);
            expect(email.text).not.toContain('&amp;');

            for (const body of [email.text, email.html]) {
                expect(body).toContain(change);
                expect(body).toContain(when);
                expect(body).toContain('contact an administrator');
            }
        },
    );

    it.each(notices)('the %s notice has no link', (_name, email) => {
        for (const part of [email.subject, email.text, email.html]) {
            expect(part).not.toMatch(/https?:|href|<a\s|www\./i);
        }
    });

    it.each([
        [
            passkeyAddedEmail,
            true,
            'A security key was added to your account mika.',
        ],
        [
            passkeyAddedEmail,
            false,
            'A synced passkey was added to your account mika.',
        ],
        [
            passkeyRemovedEmail,
            true,
            'A security key was removed from your account mika, and its other sessions were signed out.',
        ],
        [
            passkeyRemovedEmail,
            false,
            'A synced passkey was removed from your account mika, and its other sessions were signed out.',
        ],
    ])(
        'a passkey notice names the passkey by kind',
        (template, deviceBound, sentence) => {
            const email = template({ username: 'mika', deviceBound, at });

            expect(email.text).toContain(sentence);
            expect(email.html).toContain(`<p>${sentence}</p>`);
        },
    );

    it('the password notice says the other sessions were signed out', () => {
        const email = passwordChangedEmail({ username: 'mika', at });

        expect(email.text).toContain(
            'The password for your account mika was changed, and its other sessions were signed out.',
        );
    });

    it('the invite carries the link and states the expiry', () => {
        expect(invite.text).toContain(LINK);
        expect(invite.html).toContain(`<a href="${LINK}">`);
        expect(invite.subject).not.toContain(TOKEN);
        for (const body of [invite.text, invite.html]) {
            expect(body).toContain(`expires on ${when}`);
        }
    });

    it('the invite escapes the username and inviter in the HTML', () => {
        expect(invite.html.split(escaped)).toHaveLength(3);
        expect(invite.html).not.toContain('<script>');
        expect(invite.text.split(hostile)).toHaveLength(3);
    });
});

describe('entryReportedEmail', () => {
    const link = 'https://admin.sedaia-designs.org/dashboard/audit?entry=42';
    const email = entryReportedEmail({
        action: 'auth.login',
        at: new Date('2026-12-25T15:04:00Z'),
        link,
    });

    it('carries the action, the time and the link', () => {
        for (const body of [email.text, email.html]) {
            expect(body).toContain('Action: auth.login');
            expect(body).toContain('When: Fri, 25 Dec 2026 15:04:00 GMT');
        }
        expect(email.text).toContain(link);
        expect(email.html).toContain(`<a href="${link}">`);
        expect(email.subject).not.toContain('auth.login');
    });

    it('links to the entry on the admin origin', () => {
        expect(
            auditEntryLink(
                {
                    WEBAUTHN_RP_ID: 'localhost',
                    WEBAUTHN_ORIGIN: 'http://localhost:3004',
                    WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
                },
                42,
            ),
        ).toBe('http://localhost:3004/dashboard/audit?entry=42');
    });
});
