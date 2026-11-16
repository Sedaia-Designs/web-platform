import { createRoute, z } from '@hono/zod-openapi';
import {
    InvalidRequestException,
    ResourceNotFoundException,
} from '../../../lib/errors.ts';
import { ApiTags } from '../../../lib/openapi.ts';
import {
    errorResponse,
    jsonResponse,
    redirectResponse,
    textResponse,
} from '../../../lib/responses.ts';
import { createRouter } from '../../../lib/router.ts';
import type { SacrCatalogSource } from '../../catalogs/types.ts';
import { SacrCatalogSchema, SacrReleaseSchema } from '../../schemas.ts';
import type { SacrRelease } from '../../schemas.ts';

/*
 * Sakura Character Rig download routes, mounted at /v1/products/sakura-character-rig.
 *
 * Path segments: `branch` is `release`, `beta` or `canary`; `major` is the major version
 * with or without its branch letter (`R7` or `7`); `semver` is `minor.patch` or
 * `major.minor.patch` (`4.1` or `7.4.1`); `build` is a build key such as `Standard`.
 */

const branchPrefixes: Record<string, string> = {
    release: 'R',
    beta: 'B',
    canary: 'C',
};
const majorPattern = /^[0-9]+$/;
const versionPattern = /^[0-9]+\.[0-9]+(\.[0-9]+)?$/;

function parseBranch(value: string): string {
    const key = value.toLowerCase();
    if (!(key in branchPrefixes)) {
        throw new InvalidRequestException('Unknown release branch');
    }
    return key;
}

function parseMajor(value: string, branch: string): string {
    const prefix = branchPrefixes[branch]!;
    const number = value.startsWith(prefix)
        ? value.slice(prefix.length)
        : value;
    if (!majorPattern.test(number)) {
        throw new InvalidRequestException('Invalid major version');
    }
    return `${prefix}${number}`;
}

function parseVersion(value: string, major: string): string {
    if (!versionPattern.test(value)) {
        throw new InvalidRequestException('Invalid version');
    }
    const number = major.slice(1);
    const semver = value.split('.').length === 2 ? `${number}.${value}` : value;
    if (semver.split('.')[0] !== number) {
        throw new InvalidRequestException('Invalid version');
    }
    return `${major[0]}${semver}`;
}

function releaseVersion(params: {
    branch: string;
    major: string;
    semver: string;
}): [branch: string, version: string] {
    const branch = parseBranch(params.branch);
    return [
        branch,
        parseVersion(params.semver, parseMajor(params.major, branch)),
    ];
}

async function versions(
    catalog: SacrCatalogSource,
    branch: string,
): Promise<SacrRelease[]> {
    const entry = (await catalog.downloadCatalog()).branches[branch];
    if (!entry) throw new ResourceNotFoundException('Branch not found');
    return entry.versions;
}

const branchParam = z.string().openapi({
    description: 'One of `release`, `beta` or `canary`.',
    example: 'release',
});
const majorParam = z.string().openapi({
    description:
        'Major version with or without the branch letter, e.g. R7 or 7.',
    example: 'R7',
});
const semverParam = z.string().openapi({
    description:
        'Version as `minor.patch` or `major.minor.patch`, e.g. 4.1 or 7.4.1.',
    example: '7.4.1',
});
const buildParam = z.string().openapi({
    description: 'Build key, e.g. Standard or Lite.',
    example: 'Standard',
});

const buildParams = z.object({
    branch: branchParam,
    major: majorParam,
    semver: semverParam,
    build: buildParam,
});

const tags = [ApiTags.SACR];

export const sacr = createRouter()
    .openapi(
        createRoute({
            method: 'get',
            path: '/',
            operationId: 'get-sacr-catalog',
            tags,
            summary: 'Get the full SACR download catalog.',
            responses: {
                200: jsonResponse(
                    SacrCatalogSchema,
                    'Every branch with its releases and builds.',
                ),
            },
        }),
        async (c) => c.json(await c.var.catalogs.sacr.downloadCatalog(), 200),
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}',
            operationId: 'list-sacr-versions',
            tags,
            summary: 'List the versions published on a branch, newest first.',
            request: { params: z.object({ branch: branchParam }) },
            responses: {
                200: jsonResponse(
                    z.array(z.string()),
                    'Version strings such as R7.4.1, newest first.',
                ),
                400: errorResponse('Unknown branch.'),
                404: errorResponse('The branch has no catalog entry.'),
            },
        }),
        async (c) => {
            const branch = parseBranch(c.req.valid('param').branch);
            const releases = await versions(c.var.catalogs.sacr, branch);
            return c.json(
                releases.map((release) => release.version),
                200,
            );
        },
    )
    // Registered before /{branch}/{major} so `latest` is not read as a major version.
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/latest',
            operationId: 'get-latest-sacr-release',
            tags,
            summary: 'Get the newest release on a branch.',
            request: { params: z.object({ branch: branchParam }) },
            responses: {
                200: jsonResponse(
                    SacrReleaseSchema,
                    'The newest release with its builds.',
                ),
                400: errorResponse('Unknown branch.'),
                404: errorResponse('The branch has no releases.'),
            },
        }),
        async (c) => {
            const branch = parseBranch(c.req.valid('param').branch);
            const latest = (await versions(c.var.catalogs.sacr, branch))[0];
            if (!latest) {
                throw new ResourceNotFoundException(
                    'No releases found for branch',
                );
            }
            return c.json(latest, 200);
        },
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/{major}',
            operationId: 'list-sacr-major-releases',
            tags,
            summary:
                'List the releases of one major version on a branch, newest first.',
            request: {
                params: z.object({ branch: branchParam, major: majorParam }),
            },
            responses: {
                200: jsonResponse(
                    z.array(SacrReleaseSchema),
                    'Releases of the major version, newest first.',
                ),
                400: errorResponse(
                    'Unknown branch or malformed major version.',
                ),
                404: errorResponse('The branch has no catalog entry.'),
            },
        }),
        async (c) => {
            const params = c.req.valid('param');
            const branch = parseBranch(params.branch);
            const prefix = parseMajor(params.major, branch);
            const releases = await versions(c.var.catalogs.sacr, branch);
            return c.json(
                releases.filter(
                    (release) => release.version.split('.')[0] === prefix,
                ),
                200,
            );
        },
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/{major}/{semver}',
            operationId: 'get-sacr-release',
            tags,
            summary: 'Get one release.',
            request: {
                params: z.object({
                    branch: branchParam,
                    major: majorParam,
                    semver: semverParam,
                }),
            },
            responses: {
                200: jsonResponse(
                    SacrReleaseSchema,
                    'The release with its builds.',
                ),
                400: errorResponse('Unknown branch or malformed version.'),
                404: errorResponse('The release does not exist.'),
            },
        }),
        async (c) => {
            const [branch, version] = releaseVersion(c.req.valid('param'));
            const release = (await versions(c.var.catalogs.sacr, branch)).find(
                (entry) => entry.version === version,
            );
            if (!release) {
                throw new ResourceNotFoundException('Version not found');
            }
            return c.json(release, 200);
        },
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/{major}/{semver}/{build}',
            operationId: 'download-sacr-build',
            tags,
            summary: 'Download a build.',
            request: { params: buildParams },
            responses: {
                302: redirectResponse(
                    'Redirect to the build archive on the CDN.',
                ),
                400: errorResponse('Unknown branch or malformed version.'),
                404: errorResponse('The build does not exist.'),
            },
        }),
        async (c) => {
            const params = c.req.valid('param');
            const [branch, version] = releaseVersion(params);
            const catalog = c.var.catalogs.sacr;
            const artifact = await catalog.artifact(
                branch,
                version,
                params.build,
            );
            if (!artifact) {
                throw new ResourceNotFoundException('Build not found');
            }
            return c.redirect(catalog.downloadUrl(artifact.path), 302);
        },
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/{major}/{semver}/{build}/sha',
            operationId: 'get-sacr-build-checksum',
            tags,
            summary: 'Get the SHA-256 checksum of a build archive.',
            request: { params: buildParams },
            responses: {
                200: textResponse(
                    'Lowercase hex SHA-256 of the archive, as plain text.',
                ),
                400: errorResponse('Unknown branch or malformed version.'),
                404: errorResponse('The build does not exist.'),
            },
        }),
        async (c) => {
            const params = c.req.valid('param');
            const [branch, version] = releaseVersion(params);
            const artifact = await c.var.catalogs.sacr.artifact(
                branch,
                version,
                params.build,
            );
            if (!artifact) {
                throw new ResourceNotFoundException('Build not found');
            }
            return c.text(artifact.sha256, 200);
        },
    );
