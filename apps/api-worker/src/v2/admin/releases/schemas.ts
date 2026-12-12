// region Imports
import { z } from 'zod';
import {
    RELEASE_CHANGELOG_MAX_BYTES,
    RELEASE_NOTES_MAX_BYTES,
} from '~/v2/admin/constants.ts';
import { STATUS_LABELS } from './labels';
import { VERSION_MAX_LENGTH } from './versions';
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

const requires = z
    .object({
        version: z.string().trim().min(1).max(32),
        basis: z.enum(['stated', 'current at release']),
    })
    .nullable();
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

// region Releases
/** `POST /projects/{slug}/releases`: a new draft. The version may carry its branch's prefix. */
export const releaseCreate = z.object({
    branchKey,
    version: releaseVersion,
    productName: optionalText(200).default(null),
    requires: requires.default(null),
    license: optionalText(200).default(null),
    changelog: markdown(RELEASE_CHANGELOG_MAX_BYTES).default(''),
    notes: markdown(RELEASE_NOTES_MAX_BYTES).default(''),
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
export const projectSlug = slug;
// endregion
