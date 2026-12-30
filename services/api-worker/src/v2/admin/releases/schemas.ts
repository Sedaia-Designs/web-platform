// region Imports
import { z } from 'zod';
import {
    API_KEY_DEFAULT_EXPIRY_DAYS,
    API_KEY_MAX_EXPIRY_DAYS,
} from '~/v2/ci/lib/constants';
import {
    RELEASE_BUILD_CONTENT_TYPES,
    RELEASE_BUILD_NOTES_MAX_LENGTH,
    RELEASE_BUILDS_MAX,
    RELEASE_CHANGELOG_MAX_BYTES,
    RELEASE_NOTES_MAX_BYTES,
    STORAGE_UPLOAD_MAX_BYTES,
} from '~/v2/admin/constants.ts';
import { STATUS_LABELS } from './labels';
import { LISTING_VERSION_MAX_LENGTH, VERSION_MAX_LENGTH } from './versions';
// endregion

/**
 * Request schemas for the release routes. Every body is checked here before any database call;
 * what needs the database (a version's prefix, which branch exists) is checked by the route.
 */

// region Fields
const encoder = new TextEncoder();

/** A trimmed optional text: empty means none. */
function optionalText(max: number) {
    return z
        .string()
        .trim()
        .max(max)
        .nullable()
        .transform((value) => value || null);
}

/**
 * A Markdown document: its ends are trimmed, then it's stored as written, up to `maxBytes` of
 * UTF-8.
 */
function markdown(maxBytes: number) {
    return z
        .string()
        .trim()
        .refine((value) => encoder.encode(value).length <= maxBytes, {
            message: `Must be at most ${maxBytes / 1024} KB`,
        });
}

const slug = z
    .string()
    .trim()
    .max(64)
    .regex(
        /^[a-z0-9]+(-[a-z0-9]+)*$/,
        'Use lowercase letters, digits and single hyphens',
    );

const cdnPrefix = z
    .string()
    .trim()
    .max(255)
    .regex(
        /^([a-z0-9]+(-[a-z0-9]+)*\/)+$/,
        'Use lowercase folder names ending in "/", e.g. blender/sakura-character-rig/',
    );

const branchKey = z
    .string()
    .trim()
    .max(32)
    .regex(/^[a-z]+$/, 'Use lowercase letters only');

const branch = z.object({
    key: branchKey,
    prefix: z
        .string()
        .trim()
        .regex(/^[A-Z]$/, 'Use one capital letter'),
    description: z.string().trim().max(500),
});

const updatedAt = z.iso.datetime({ offset: true });

const releaseVersion = z.string().trim().min(1).max(VERSION_MAX_LENGTH);

/**
 * A release's version of each listing that has its own versions. A blank version removes the
 * listing's entry; what a listing accepts depends on its scheme, which the route checks.
 */
const listingVersions = z
    .array(
        z.object({
            listingId: z.uuid(),
            version: z
                .string()
                .trim()
                .max(LISTING_VERSION_MAX_LENGTH)
                .regex(/^\S*$/, "Versions can't contain spaces"),
        }),
    )
    .max(100);

const requires = z
    .object({
        version: z.string().trim().min(1).max(32),
        basis: z.enum(['stated', 'current at release']),
    })
    .nullable();

/** A build's key, as `release_builds.build_key` allows it. */
const buildKey = z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(
        /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
        'Use letters, digits, ".", "_" and "-", starting with a letter or digit',
    );

/**
 * A build's file name, as `release_builds.file_name` allows it: it becomes the last part of the
 * download URL, so no folders, spaces or `..`.
 */
const fileName = z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(
        /^[A-Za-z0-9][A-Za-z0-9._+-]*$/,
        'Use letters, digits, ".", "_", "+" and "-", starting with a letter or digit',
    )
    .refine((value) => !value.includes('..'), {
        message: 'Must not contain ".."',
    });

const buildLabel = z.string().trim().min(1).max(100);
const buildNotes = optionalText(RELEASE_BUILD_NOTES_MAX_LENGTH);
// endregion

// region Projects
/** `POST /projects`: a project's settings and its branches, in display order. */
export const projectCreate = z.object({
    slug,
    name: z.string().trim().min(1).max(200),
    cdnPrefix,
    multiBuild: z.boolean(),
    versionFolders: z.boolean(),
    targetSoftware: optionalText(100),
    repositoryUrl: z
        .string()
        .trim()
        .max(500)
        .regex(/^(https:\/\/\S+)?$/, 'Must be an https:// URL')
        .nullable()
        .transform((value) => value || null),
    gitTagFormat: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(/^\S+$/, "Git tags can't contain spaces")
        .refine((value) => value.includes('{version}'), {
            message: 'Must contain {version}',
        }),
    fileNameTemplate: optionalText(200),
    changelogPresets: z
        .array(z.string().trim().min(1).max(100))
        .max(50)
        .transform((presets) => [...new Set(presets)]),
    branches: z
        .array(branch)
        .min(1)
        .max(26)
        .superRefine((branches, ctx) => {
            for (const field of ['key', 'prefix'] as const) {
                const seen = new Set<string>();
                branches.forEach((b, index) => {
                    if (seen.has(b[field])) {
                        ctx.addIssue({
                            code: 'custom',
                            message: `Each branch needs its own ${field}`,
                            path: [index, field],
                        });
                    }
                    seen.add(b[field]);
                });
            }
        }),
});

/** `PATCH /projects/{slug}`: every setting, and the row version the panel loaded. */
export const projectEdit = projectCreate.extend({ updatedAt });

export type ProjectInput = z.infer<typeof projectCreate>;
// endregion

// region Builds
/**
 * A new build, without its file. The key may be left out for a single-build project, which
 * uses `SINGLE_BUILD_KEY`; a multi-build project's route refuses a build without one.
 */
export const buildCreate = z.object({
    buildKey: buildKey.optional(),
    label: buildLabel,
    notes: buildNotes.default(null),
    fileName,
});

export type BuildCreateInput = z.infer<typeof buildCreate>;

/** Builds sent together: their keys and file names must differ. */
const newBuilds = z
    .array(buildCreate)
    .max(RELEASE_BUILDS_MAX)
    .superRefine((builds, ctx) => {
        for (const field of ['buildKey', 'fileName'] as const) {
            const seen = new Set<string>();
            builds.forEach((b, index) => {
                const value = b[field];
                if (value === undefined) return;
                if (seen.has(value)) {
                    ctx.addIssue({
                        code: 'custom',
                        message: `Each build needs its own ${field === 'buildKey' ? 'key' : 'file name'}`,
                        path: [index, field],
                    });
                }
                seen.add(value);
            });
        }
    });

/**
 * `PATCH /{id}/builds/{buildId}`: the build's row version and the fields to change; fields left
 * out keep their value. The key and file name change only before the build is published.
 */
export const buildEdit = z.object({
    updatedAt,
    buildKey: buildKey.optional(),
    label: buildLabel.optional(),
    notes: buildNotes.optional(),
    fileName: fileName.optional(),
});

export type BuildEditInput = z.infer<typeof buildEdit>;

/** `PUT /{id}/builds/order`: every build of the release, in the order wanted. */
export const buildOrder = z.object({
    buildIds: z
        .array(z.uuid())
        .min(1)
        .max(RELEASE_BUILDS_MAX)
        .refine((ids) => new Set(ids).size === ids.length, {
            message: 'Each build can appear once',
        }),
});

/**
 * `POST /{id}/builds/{buildId}/upload`: the file the browser is about to `PUT`, hashed in the
 * browser first.
 */
export const uploadStart = z.object({
    size: z.number().int().positive().max(STORAGE_UPLOAD_MAX_BYTES),
    contentType: z
        .string()
        .trim()
        .toLowerCase()
        .pipe(
            z.enum(RELEASE_BUILD_CONTENT_TYPES, {
                message:
                    'This file type is not allowed; send other files as application/octet-stream',
            }),
        ),
    sha256: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[0-9a-f]{64}$/, 'Must be a SHA-256 in hex'),
});

export type UploadStartInput = z.infer<typeof uploadStart>;

/** `POST /{id}/builds/{buildId}/upload/finish`: the upload `…/upload` started. */
export const uploadFinish = z.object({ uploadId: z.uuid() });
// endregion

// region Releases
/**
 * `POST /projects/{slug}/releases`: a new draft, with any builds it starts with (no files). The
 * version may carry its branch's prefix.
 */
export const releaseCreate = z.object({
    branchKey,
    version: releaseVersion,
    productName: optionalText(200).default(null),
    requires: requires.default(null),
    license: optionalText(200).default(null),
    changelog: markdown(RELEASE_CHANGELOG_MAX_BYTES).default(''),
    notes: markdown(RELEASE_NOTES_MAX_BYTES).default(''),
    builds: newBuilds.default([]),
    listingVersions: listingVersions.optional(),
});

/**
 * `PATCH /{id}`: the row version the editor loaded and the fields to change; fields left out
 * keep their value. The branch and version change only on a draft, and `hidden` only once
 * published.
 */
export const releaseEdit = z.object({
    updatedAt,
    branchKey: branchKey.optional(),
    version: releaseVersion.optional(),
    productName: optionalText(200).optional(),
    requires: requires.optional(),
    license: optionalText(200).optional(),
    changelog: markdown(RELEASE_CHANGELOG_MAX_BYTES).optional(),
    notes: markdown(RELEASE_NOTES_MAX_BYTES).optional(),
    hidden: z.boolean().optional(),
    listingVersions: listingVersions.optional(),
});

export type ReleaseCreateInput = z.infer<typeof releaseCreate>;
export type ReleaseEditInput = z.infer<typeof releaseEdit>;

/** `PUT /{id}/labels`: every label the release is to have; any it has but isn't sent come off. */
export const labelsBody = z.object({
    labels: z
        .array(z.enum(STATUS_LABELS))
        .max(STATUS_LABELS.length * 2)
        .transform((labels) => STATUS_LABELS.filter((l) => labels.includes(l))),
});
// endregion

// region Parameters
export const releaseId = z.uuid();
export const buildId = z.uuid();
export const projectSlug = slug;
export const listingId = z.uuid();
/** A username in a `/managers/{username}` path. */
export const managerUsername = z.string().trim().min(1).max(64);
// endregion

// region Keys
/** A key id in a `/keys/{id}` path. */
export const apiKeyId = z.uuid();

/**
 * `POST /{slug}/keys`: the key's name, what it may do, the branches it may write (none: every
 * branch; the route checks they exist) and how many days it lives.
 */
export const apiKeyCreate = z.object({
    name: z.string().trim().min(1).max(64),
    scope: z.enum(['draft', 'publish']),
    branches: z.array(z.string().trim().min(1).max(32)).max(50).default([]),
    expiresInDays: z
        .int()
        .min(1)
        .max(API_KEY_MAX_EXPIRY_DAYS)
        .default(API_KEY_DEFAULT_EXPIRY_DAYS),
});
// endregion

// region Publishing
/**
 * `POST /{id}/publish`: the row version the editor loaded, the date (today, or a later one to
 * schedule; left out or `null` for today), and the labels the release takes as it goes out.
 */
export const releasePublish = z.object({
    updatedAt,
    date: z.iso.date().nullable().default(null),
    labels: labelsBody.shape.labels.default([]),
});

export type ReleasePublishInput = z.infer<typeof releasePublish>;

/** `POST /{id}/unschedule` and `POST /{id}/builds/{buildId}/publish`: the row version loaded. */
export const rowVersion = z.object({ updatedAt });
// endregion

// region Deletion
/**
 * `DELETE /{id}`: the row version loaded, and, to delete a release already scheduled for
 * deletion now, its version as displayed (`R7.4.1`), typed as confirmation.
 */
export const releaseDelete = z.object({
    updatedAt,
    confirmVersion: z
        .string()
        .trim()
        .max(VERSION_MAX_LENGTH + 1)
        .optional(),
});
// endregion

// region Listings
const listingFields = z.record(z.string(), z.unknown());

/** `POST /projects/{slug}/listings`: the platform's key and its fields, which the registry checks. */
export const listingCreate = z.object({
    platform: z.string().trim().min(1).max(64),
    fields: listingFields,
});

/**
 * `PATCH /projects/{slug}/listings/{id}`: the row version loaded, and what to change: the
 * fields, `hidden`, `perReleaseVersions` and/or `versionScheme`.
 */
export const listingEdit = z
    .object({
        updatedAt,
        fields: listingFields.optional(),
        hidden: z.boolean().optional(),
        perReleaseVersions: z.boolean().optional(),
        versionScheme: z.enum(['semver', 'free']).optional(),
    })
    .refine(
        (body) =>
            body.fields !== undefined ||
            body.hidden !== undefined ||
            body.perReleaseVersions !== undefined ||
            body.versionScheme !== undefined,
        {
            message:
                'Send fields, hidden, perReleaseVersions, versionScheme or several',
        },
    );

/** `PUT /projects/{slug}/listings/order`: every listing of the project, in the order wanted. */
export const listingOrder = z.object({
    listingIds: z
        .array(z.uuid())
        .min(1)
        .max(100)
        .refine((ids) => new Set(ids).size === ids.length, {
            message: 'Each listing can appear once',
        }),
});
// endregion
