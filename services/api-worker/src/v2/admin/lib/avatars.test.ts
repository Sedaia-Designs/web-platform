// Specs for the profile picture key and URL helpers.
import { describe, expect, it } from 'vitest';
import { avatarKey, avatarUrl, isAvatarImageType } from './avatars.ts';

const USER_ID = '11111111-1111-1111-1111-111111111111';

/** The shape `admin.users.avatar_key` requires, for {@link USER_ID}. */
const KEY_SHAPE = new RegExp(
    `^avatars/${USER_ID}/[a-z0-9_-]{1,64}\\.(avif|png|jpg|webp)$`,
);

describe('avatarKey', () => {
    it.each([
        ['image/webp', 'webp'],
        ['image/png', 'png'],
        ['image/jpeg', 'jpg'],
        ['image/avif', 'avif'],
    ] as const)(
        'puts a %s under the account, with a random name',
        (type, ext) => {
            const key = avatarKey(USER_ID, type);
            expect(key).toMatch(KEY_SHAPE);
            expect(key).toMatch(
                new RegExp(`^avatars/${USER_ID}/[0-9a-f]{32}\\.${ext}$`),
            );
        },
    );

    it('gives each upload a new name', () => {
        expect(avatarKey(USER_ID, 'image/webp')).not.toBe(
            avatarKey(USER_ID, 'image/webp'),
        );
    });
});

describe('isAvatarImageType', () => {
    it('accepts the image types an avatar can have', () => {
        expect(isAvatarImageType('image/webp')).toBe(true);
        expect(isAvatarImageType('image/jpeg')).toBe(true);
    });

    it.each(['image/svg+xml', 'text/html', 'image/gif', 'toString', 42, null])(
        'refuses %s',
        (value) => {
            expect(isAvatarImageType(value)).toBe(false);
        },
    );
});

describe('avatarUrl', () => {
    const key = `avatars/${USER_ID}/abc.webp`;

    it('serves the key from the asset CDN', () => {
        expect(avatarUrl('https://assets.sedaia-designs.org', key)).toBe(
            `https://assets.sedaia-designs.org/${key}`,
        );
    });

    it('ignores a trailing slash on the origin', () => {
        expect(avatarUrl('http://localhost:8787/', key)).toBe(
            `http://localhost:8787/${key}`,
        );
    });

    it('answers null for an account without one', () => {
        expect(avatarUrl('https://assets.sedaia-designs.org', null)).toBeNull();
    });
});
