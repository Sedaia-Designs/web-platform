// AI-written at the user's request: specs for the WebAuthn relying party settings.
import { describe, expect, it } from 'vitest';
import { getWebAuthnConfig } from './webauthn';

const production = {
    WEBAUTHN_RP_ID: 'admin.sedaia-designs.org',
    WEBAUTHN_ORIGIN: 'https://admin.sedaia-designs.org',
    WEBAUTHN_RP_NAME: 'Sedaia Designs Admin',
};

describe('getWebAuthnConfig', () => {
    it('returns the production relying party', () => {
        expect(getWebAuthnConfig(production)).toEqual({
            rpID: 'admin.sedaia-designs.org',
            rpName: 'Sedaia Designs Admin',
            origin: 'https://admin.sedaia-designs.org',
        });
    });

    it('accepts plain http on localhost for local dev', () => {
        expect(
            getWebAuthnConfig({
                ...production,
                WEBAUTHN_RP_ID: 'localhost',
                WEBAUTHN_ORIGIN: 'http://localhost:3004',
            }),
        ).toMatchObject({ rpID: 'localhost', origin: 'http://localhost:3004' });
    });

    it('accepts an RP ID that is a parent domain of the origin', () => {
        expect(
            getWebAuthnConfig({
                ...production,
                WEBAUTHN_RP_ID: 'sedaia-designs.org',
            }),
        ).toMatchObject({ rpID: 'sedaia-designs.org' });
    });

    it.each([
        ['a missing RP ID', { WEBAUTHN_RP_ID: '' }],
        [
            'an RP ID with a scheme',
            { WEBAUTHN_RP_ID: 'https://admin.sedaia-designs.org' },
        ],
        ['an RP ID with a port', { WEBAUTHN_RP_ID: 'localhost:3004' }],
        ['a missing RP name', { WEBAUTHN_RP_NAME: '  ' }],
        ['a missing origin', { WEBAUTHN_ORIGIN: '' }],
        [
            'an origin with a path',
            { WEBAUTHN_ORIGIN: 'https://admin.sedaia-designs.org/login' },
        ],
        [
            'an origin with a trailing slash',
            { WEBAUTHN_ORIGIN: 'https://admin.sedaia-designs.org/' },
        ],
        [
            'plain http off localhost',
            { WEBAUTHN_ORIGIN: 'http://admin.sedaia-designs.org' },
        ],
        [
            'an origin on another site',
            { WEBAUTHN_ORIGIN: 'https://admin.example.com' },
        ],
        [
            'a look-alike suffix',
            {
                WEBAUTHN_ORIGIN:
                    'https://evil-admin.sedaia-designs.org.example',
            },
        ],
        [
            'the API origin instead of the admin app',
            { WEBAUTHN_ORIGIN: 'https://api.sedaia-designs.org' },
        ],
    ])('throws on %s', (_, override) => {
        expect(() =>
            getWebAuthnConfig({ ...production, ...override }),
        ).toThrow();
    });
});
