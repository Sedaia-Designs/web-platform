import { z } from 'zod';
import { RELEASE_BUILDS_MAX } from '~/v2/admin/constants.ts';
import {
    buildCreate,
    releaseCreate,
    uploadStart,
} from '~/v2/admin/releases/schemas';

/** Request schemas for the CI routes, built from the release routes' fields. */

/** The longest `Idempotency-Key` accepted. */
export const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/** The `Idempotency-Key` header, such as `<repo>@<tag>`. */
export const idempotencyKey = z
    .string({ error: 'This header is required' })
    .trim()
    .min(1, 'This header is required')
    .max(
        IDEMPOTENCY_KEY_MAX_LENGTH,
        `Must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters`,
    );

/** One build of a manifest: its key, file name and the file's declared size, type and hash. */
const manifestBuild = uploadStart.extend({
    name: buildCreate.shape.buildKey.unwrap(),
    fileName: buildCreate.shape.fileName,
});

/** The builds of a manifest: at least one, each with its own name and file name. */
const manifestBuilds = z
    .array(manifestBuild)
    .min(1)
    .max(RELEASE_BUILDS_MAX)
    .superRefine((builds, ctx) => {
        for (const field of ['name', 'fileName'] as const) {
            const seen = new Set<string>();
            builds.forEach((build, index) => {
                const value = build[field];
                if (seen.has(value)) {
                    ctx.addIssue({
                        code: 'custom',
                        message: `Each build needs its own ${field === 'name' ? 'name' : 'file name'}`,
                        path: [index, field],
                    });
                }
                seen.add(value);
            });
        }
    });

/** `POST /releases`: the manifest. */
export const manifestCreate = z.object({
    branch: releaseCreate.shape.branchKey,
    version: releaseCreate.shape.version,
    changelog: releaseCreate.shape.changelog.unwrap(),
    notes: releaseCreate.shape.notes,
    builds: manifestBuilds,
});

/** `PUT /releases/{id}`: what replaces the draft's changelog, notes and builds. */
export const manifestReplace = manifestCreate.omit({
    branch: true,
    version: true,
});

export type ManifestBuild = z.infer<typeof manifestBuild>;
export type ManifestCreateInput = z.infer<typeof manifestCreate>;
export type ManifestReplaceInput = z.infer<typeof manifestReplace>;
