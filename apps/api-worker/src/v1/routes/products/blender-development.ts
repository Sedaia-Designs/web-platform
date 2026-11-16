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
import {
    blenderDevelopmentArtifacts,
    type BlenderDevelopmentCatalogSource,
} from '../../catalogs/types.ts';
import {
    type BlenderDevelopmentArtifact,
    BlenderDevelopmentArtifactSchema,
    BlenderDevelopmentCatalogSchema,
} from '../../schemas.ts';

/* Blender Development download routes, mounted at /v1/products/blender-development. */

const majorPattern = /^[BC][0-9]+$/;
const versionPattern = /^[0-9]+\.[0-9]+\.[0-9]+-(beta\.[0-9]+|SNAPSHOT)$/;

function parseBranch(value: string): string {
    const key = value.toLowerCase();
    if (key !== 'beta' && key !== 'canary') {
        throw new InvalidRequestException('Unknown Blender Development branch');
    }
    return key;
}

function parseMajor(value: string, branch: string): string {
    const key = value.toUpperCase();
    const prefix = branch === 'beta' ? 'B' : 'C';
    if (!majorPattern.test(key) || key[0] !== prefix) {
        throw new InvalidRequestException('Invalid major version');
    }
    return key;
}

function parseVersion(value: string, major: string): string {
    if (!versionPattern.test(value) || value.split('.')[0] !== major.slice(1)) {
        throw new InvalidRequestException('Invalid version');
    }
    return value;
}

/** Major, minor, patch and beta number; `SNAPSHOT` counts as beta 0. */
function versionOrder(artifact: BlenderDevelopmentArtifact): number[] {
    const [release = '', prerelease = ''] = artifact.version.split('-');
    const beta = prerelease.startsWith('beta.')
        ? Number(prerelease.slice(5))
        : 0;
    return [...release.split('.').map(Number), beta];
}

function compareVersions(
    left: BlenderDevelopmentArtifact,
    right: BlenderDevelopmentArtifact,
): number {
    const a = versionOrder(left);
    const b = versionOrder(right);
    const index = a.findIndex((value, i) => value !== b[i]);
    return index === -1 ? 0 : a[index]! - b[index]!;
}

/** The newest artifact; the first one wins a tie, like Kotlin's `maxWithOrNull`. */
function newest(
    artifacts: BlenderDevelopmentArtifact[],
): BlenderDevelopmentArtifact | undefined {
    return artifacts.reduce<BlenderDevelopmentArtifact | undefined>(
        (best, artifact) =>
            !best || compareVersions(best, artifact) < 0 ? artifact : best,
        undefined,
    );
}

async function artifacts(
    catalog: BlenderDevelopmentCatalogSource,
): Promise<BlenderDevelopmentArtifact[]> {
    return blenderDevelopmentArtifacts(await catalog.downloadCatalog());
}

const branchParam = z.string().openapi({
    description: 'One of `beta` or `canary`.',
    example: 'canary',
});
const majorParam = z.string().openapi({
    description: 'Major version with its branch letter, e.g. B1 or C0.',
    example: 'C0',
});
const semverParam = z.string().openapi({
    description: 'Full version, e.g. 1.0.0-beta.3 or 0.10.0-SNAPSHOT.',
    example: '0.10.0-SNAPSHOT',
});
const fileNameParam = z.string().openapi({
    description:
        'Archive file name, e.g. BlenderPythonDevelopment-1.0.0-beta.3.zip.',
    example: 'BlenderPythonDevelopment-0.10.0-SNAPSHOT.zip',
});

const artifactParams = z.object({
    branch: branchParam,
    major: majorParam,
    semver: semverParam,
    fileName: fileNameParam,
});

/** Validates the path and finds the matching artifact, or throws a 404. */
async function findArtifact(
    catalog: BlenderDevelopmentCatalogSource,
    params: z.infer<typeof artifactParams>,
): Promise<BlenderDevelopmentArtifact> {
    const branch = parseBranch(params.branch);
    const major = parseMajor(params.major, branch);
    const version = parseVersion(params.semver, major);
    const artifact = (await artifacts(catalog)).find(
        (entry) =>
            entry.branch === branch &&
            entry.major === major &&
            entry.version === version &&
            entry.fileName === params.fileName,
    );
    if (!artifact) {
        throw new ResourceNotFoundException('Download artifact not found');
    }
    return artifact;
}

const tags = [ApiTags.BLENDER_DEV];

export const blenderDevelopment = createRouter()
    .openapi(
        createRoute({
            method: 'get',
            path: '/',
            operationId: 'get-blender-development-catalog',
            tags,
            summary: 'Get the full Blender Development download catalog.',
            responses: {
                200: jsonResponse(
                    BlenderDevelopmentCatalogSchema,
                    'Artifacts grouped by branch and major version.',
                ),
            },
        }),
        async (c) =>
            c.json(
                await c.var.catalogs.blenderDevelopment.downloadCatalog(),
                200,
            ),
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}',
            operationId: 'list-blender-development-versions',
            tags,
            summary: 'List the versions published on a branch.',
            request: { params: z.object({ branch: branchParam }) },
            responses: {
                200: jsonResponse(
                    z.array(z.string()),
                    'Distinct version strings on the branch.',
                ),
                400: errorResponse('Unknown branch.'),
            },
        }),
        async (c) => {
            const branch = parseBranch(c.req.valid('param').branch);
            const versions = (
                await artifacts(c.var.catalogs.blenderDevelopment)
            )
                .filter((artifact) => artifact.branch === branch)
                .map((artifact) => artifact.version);
            return c.json([...new Set(versions)], 200);
        },
    )
    // Registered before /{branch}/{major} so `latest` is not read as a major version.
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/latest',
            operationId: 'get-latest-blender-development-artifact',
            tags,
            summary: 'Get the newest artifact on a branch.',
            request: { params: z.object({ branch: branchParam }) },
            responses: {
                200: jsonResponse(
                    BlenderDevelopmentArtifactSchema,
                    'The artifact with the highest version.',
                ),
                400: errorResponse('Unknown branch.'),
                404: errorResponse('The branch has no artifacts.'),
            },
        }),
        async (c) => {
            const branch = parseBranch(c.req.valid('param').branch);
            const latest = newest(
                (await artifacts(c.var.catalogs.blenderDevelopment)).filter(
                    (artifact) => artifact.branch === branch,
                ),
            );
            if (!latest) {
                throw new ResourceNotFoundException(
                    'No artifacts found for branch',
                );
            }
            return c.json(latest, 200);
        },
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/{major}',
            operationId: 'list-blender-development-major-artifacts',
            tags,
            summary: 'List the artifacts of one major version on a branch.',
            request: {
                params: z.object({ branch: branchParam, major: majorParam }),
            },
            responses: {
                200: jsonResponse(
                    z.array(BlenderDevelopmentArtifactSchema),
                    'Artifacts of the major version.',
                ),
                400: errorResponse(
                    'Unknown branch or malformed major version.',
                ),
            },
        }),
        async (c) => {
            const params = c.req.valid('param');
            const branch = parseBranch(params.branch);
            const major = parseMajor(params.major, branch);
            return c.json(
                (await artifacts(c.var.catalogs.blenderDevelopment)).filter(
                    (artifact) =>
                        artifact.branch === branch && artifact.major === major,
                ),
                200,
            );
        },
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/{major}/{semver}',
            operationId: 'get-blender-development-artifact',
            tags,
            summary: "Get one version's artifact.",
            request: {
                params: z.object({
                    branch: branchParam,
                    major: majorParam,
                    semver: semverParam,
                }),
            },
            responses: {
                200: jsonResponse(
                    BlenderDevelopmentArtifactSchema,
                    'The artifact.',
                ),
                400: errorResponse('Unknown branch or malformed version.'),
                404: errorResponse('The version does not exist.'),
            },
        }),
        async (c) => {
            const params = c.req.valid('param');
            const branch = parseBranch(params.branch);
            const major = parseMajor(params.major, branch);
            const version = parseVersion(params.semver, major);
            const artifact = (
                await artifacts(c.var.catalogs.blenderDevelopment)
            ).find(
                (entry) =>
                    entry.branch === branch &&
                    entry.major === major &&
                    entry.version === version,
            );
            if (!artifact) {
                throw new ResourceNotFoundException('Version not found');
            }
            return c.json(artifact, 200);
        },
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/{major}/{semver}/{fileName}',
            operationId: 'download-blender-development-artifact',
            tags,
            summary: 'Download an artifact.',
            request: { params: artifactParams },
            responses: {
                302: redirectResponse('Redirect to the archive on the CDN.'),
                400: errorResponse('Unknown branch or malformed version.'),
                404: errorResponse('The artifact does not exist.'),
            },
        }),
        async (c) => {
            const catalog = c.var.catalogs.blenderDevelopment;
            const artifact = await findArtifact(catalog, c.req.valid('param'));
            return c.redirect(catalog.downloadUrl(artifact.path), 302);
        },
    )
    .openapi(
        createRoute({
            method: 'get',
            path: '/{branch}/{major}/{semver}/{fileName}/sha',
            operationId: 'get-blender-development-artifact-checksum',
            tags,
            summary: 'Get the SHA-256 checksum of an artifact archive.',
            request: { params: artifactParams },
            responses: {
                200: textResponse(
                    'Lowercase hex SHA-256 of the archive, as plain text.',
                ),
                400: errorResponse('Unknown branch or malformed version.'),
                404: errorResponse('The artifact does not exist.'),
            },
        }),
        async (c) => {
            const artifact = await findArtifact(
                c.var.catalogs.blenderDevelopment,
                c.req.valid('param'),
            );
            return c.text(artifact.sha256, 200);
        },
    );
