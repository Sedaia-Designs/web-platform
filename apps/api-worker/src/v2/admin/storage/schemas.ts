// region Imports
import { z } from 'zod';
import {
    STORAGE_BUCKET,
    STORAGE_UPLOAD_MAX_BYTES,
} from '~/v2/admin/constants.ts';
import {
    isGrantablePrefix,
    normalizeFolder,
    normalizeKey,
    STORAGE_LEVELS,
} from './access';
// endregion

/**
 * Request schemas for the storage routes. Keys and folders are checked with
 * `access.ts`, so a request that passes carries paths the access checks can trust.
 */

// region Fields
/** The bucket; there is one for now, and it's the default. */
const bucket = z.literal(STORAGE_BUCKET).default(STORAGE_BUCKET);

const key = z
    .string()
    .refine((value) => normalizeKey(value) !== null, 'Invalid file key');

const folder = z
    .string()
    .refine(
        (value) => normalizeFolder(value) !== null,
        'Must be "" or a folder ending in "/"',
    );

const grantPrefix = folder.refine(
    isGrantablePrefix,
    'Grant folders may use only letters, digits, ".", "_" and "-"',
);

const username = z.string().min(1).max(64);
const uuid = z.uuid();
// endregion

// region Queries and bodies
/** `GET /list` */
export const listQuery = z.object({
    bucket,
    prefix: folder.default(''),
    cursor: z.string().max(1024).optional(),
});

/** `GET /object`, `DELETE /object` */
export const objectQuery = z.object({ bucket, key });

/** `POST /uploads` */
export const uploadBody = z.object({
    bucket,
    key,
    size: z.number().int().positive().max(STORAGE_UPLOAD_MAX_BYTES),
    contentType: z.string().min(1).max(255),
    overwrite: z.boolean().default(false),
});

/** `POST /uploads/{id}/finish`, `DELETE /grants/{id}` */
export const idParam = z.object({ id: uuid });

/** `POST /move` */
export const moveBody = z
    .object({
        bucket,
        from: key,
        to: key,
        overwrite: z.boolean().default(false),
    })
    .refine((body) => body.from !== body.to, {
        message: 'Must differ from "from"',
        path: ['to'],
    });

/** `GET /grants` */
export const grantsQuery = z.object({ bucket, prefix: folder.default('') });

/** `PUT /grants` */
export const grantBody = z.object({
    bucket,
    prefix: grantPrefix,
    username,
    level: z.enum(STORAGE_LEVELS),
});

/** `GET /usage` */
export const usageQuery = z.object({
    bucket,
    username: username.optional(),
    prefix: folder.optional(),
});

/** `GET /analytics` */
export const analyticsQuery = z.object({
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
});
// endregion
