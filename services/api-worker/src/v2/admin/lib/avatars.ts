// Profile pictures: where one is stored in the asset bucket, and the URL it is served at.
//
//     const key = avatarKey(userId, 'image/webp');   // avatars/<user id>/<random>.webp
//     // …put the file at `key` through ASSETS_BUCKET, then:
//     const previous = await setAvatarKey(db, userId, key);
//     // …and delete `previous` from the bucket, if there was one
//
//     avatarUrl(c.env.ASSETS_ORIGIN, row.avatar_key);   // what the API answers
import { AVATAR_IMAGE_TYPES, AVATAR_PREFIX } from '~/v2/admin/constants.ts';

/** A content type a profile picture can be uploaded as. */
export type AvatarImageType = keyof typeof AVATAR_IMAGE_TYPES;

/** Whether `value` is a content type a profile picture can be uploaded as. */
export function isAvatarImageType(value: unknown): value is AvatarImageType {
    return (
        typeof value === 'string' && Object.hasOwn(AVATAR_IMAGE_TYPES, value)
    );
}

/**
 * A new R2 key for the user's profile picture: `avatars/<user id>/<32 hex digits>.<ext>`, the
 * shape `admin.users.avatar_key` requires. Each upload gets a new random name, so the CDN never
 * serves an old image from cache and a replaced one needs no purge.
 *
 * @param userId The account's id, as `admin.users.id` has it (lowercase).
 * @param type The image's content type, which sets the extension.
 */
export function avatarKey(userId: string, type: AvatarImageType): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const name = Array.from(bytes, (byte) =>
        byte.toString(16).padStart(2, '0'),
    ).join('');
    return `${AVATAR_PREFIX}${userId}/${name}.${AVATAR_IMAGE_TYPES[type]}`;
}

/**
 * The public URL of a profile picture on the asset CDN, or `null` for an account without one.
 *
 * @param origin The asset CDN's origin, `c.env.ASSETS_ORIGIN`.
 * @param key The account's `avatar_key`.
 */
export function avatarUrl(origin: string, key: string | null): string | null {
    if (key === null) return null;
    return `${origin.replace(/\/+$/, '')}/${key}`;
}
