import type {
    ProductBranch,
    ProductBuild,
    ProductCatalog,
    ProductRelease,
} from '@sedaia/types/api/v2/responses';
import type { Context } from 'hono';
import { publicCacheHeaders } from '~/lib/cache-headers';
import { catalogReleasesTag } from '~/lib/cache-purge';
import { publicCors } from '~/lib/cors';
import { ResourceNotFoundException } from '~/lib/errors';
import { createRouter } from '~/lib/router';
import type { AppEnv } from '~/env';
import {
    findBranch,
    findBuild,
    findMajorReleases,
    findRelease,
    latestRelease,
} from './lookup.ts';

/**
 * The public release catalogs under `/v2/products`, read from the `release_catalog` view, one
 * document per project. They will replace `/v1/products`, which reads the legacy tables.
 *
 * - `GET /{project}`: the project's {@link ProductCatalog}
 * - `GET /{project}/{branch}`: the full Catalog for that branch
 * - `GET /{project}/{branch}/latest`: the release labelled Latest, else the highest version
 * - `GET /{project}/{branch}/major/{m}`: the releases of one major version, highest first
 * - `GET /{project}/{branch}/{version}`: retrieves the defined release, including all metadata.
 * - `GET /{project}/{branch}/{version}/{build}`: `302` to the build's file on the asset CDN
 * - `GET /{project}/{branch}/{version}/{build}/sha`: the build's SHA-256 as plain text
 *
 * The version and the major may carry their branch's prefix (`R7.4.1`, `R7`). An unknown
 * project, branch, version or build is a 404, and so is a major with no releases. `major/{m}` is
 * registered before `{version}/{build}`, which would otherwise take it. Responses are publicly
 * cacheable, open to the Sedaia sites through CORS, and tagged `catalog-releases-<project>`,
 * which the admin release routes purge after a change. Every route is in the v2 OpenAPI document.
 */
export const products = createRouter();
products.use('*', publicCors);
products.use(
    '/:project/*',
    publicCacheHeaders({
        tag: (c) => catalogReleasesTag(c.req.param('project') ?? ''),
    }),
);

async function catalogOf(c: Context<AppEnv>): Promise<ProductCatalog> {
    const project = c.req.param('project') ?? '';
    const catalog = await c.var.catalogs.products.catalog(project);
    if (!catalog) throw new ResourceNotFoundException('Project not found');
    return catalog;
}

async function buildOf(c: Context<AppEnv>): Promise<ProductBuild> {
    const branch = findBranch(await catalogOf(c), c.req.param('branch') ?? '');
    const release = findRelease(branch, c.req.param('version') ?? '');
    return findBuild(release, c.req.param('build') ?? '');
}

products.get('/:project', async (c) =>
    c.json<ProductCatalog>(await catalogOf(c)),
);

products.get('/:project/:branch', async (c) => {
    return c.json<ProductBranch>(
        findBranch(await catalogOf(c), c.req.param('branch') ?? ''),
    );
});

products.get('/:project/:branch/latest', async (c) => {
    const branch = findBranch(await catalogOf(c), c.req.param('branch') ?? '');
    return c.json<ProductRelease>(latestRelease(branch));
});

products.get('/:project/:branch/major/:m', async (c) => {
    const branch = findBranch(await catalogOf(c), c.req.param('branch') ?? '');
    return c.json<ProductRelease[]>(
        findMajorReleases(branch, c.req.param('m') ?? ''),
    );
});

products.get('/:project/:branch/:version', async (c) => {
    const branch = findBranch(await catalogOf(c), c.req.param('branch') ?? '');
    return c.json<ProductRelease>(
        findRelease(branch, c.req.param('version') ?? ''),
    );
});

products.get('/:project/:branch/:version/:build', async (c) => {
    const build = await buildOf(c);
    return c.redirect(c.var.catalogs.products.downloadUrl(build.path), 302);
});

products.get('/:project/:branch/:version/:build/sha', async (c) => {
    const build = await buildOf(c);
    return c.text(build.sha256, 200);
});
