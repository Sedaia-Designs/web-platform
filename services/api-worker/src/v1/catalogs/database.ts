import type { Context } from 'hono';
import type { z } from '@hono/zod-openapi';
import { useDatabase } from '~/lib/database';
import type { AppEnv } from '~/env';
import {
    BlenderDevelopmentCatalogSchema,
    RenderCatalogEntrySchema,
    SacrCatalogSchema,
} from '~/v1/schemas';
import { RenderCatalogEntrySchema as CreationRenderCatalogEntrySchema } from '~/v2/creations/schemas';
import { ProductCatalogSchema } from '~/v2/products/schemas';
import { type Catalogs, downloadUrl } from './types.ts';

/**
 * Catalog sources backed by the project database views, through this request's Hyperdrive
 * connection. Nothing connects until a route reads a catalog.
 *
 * The Ktor API kept each catalog in memory for five minutes. Worker memory does not last
 * long enough for that, so repeat reads rely on Hyperdrive's query cache and the CDN
 * cache headers instead.
 */
export function databaseCatalogs(c: Context<AppEnv>): Catalogs {
    const origin = c.env.ASSETS_ORIGIN;

    return {
        sacr: {
            downloadCatalog: () =>
                readView(c, 'sacr_download_catalog', SacrCatalogSchema),
            async artifact(branch, version, build) {
                const db = await useDatabase(c);
                const { rows } = await db.query<{
                    cdn_path: string;
                    sha256: string;
                }>({
                    text:
                        'SELECT cdn_path, sha256 FROM sacr_artifacts ' +
                        'WHERE branch_key = $1 AND version = $2 AND build_key = $3',
                    values: [branch, version, build],
                });
                const row = rows[0];
                return row
                    ? { path: row.cdn_path, sha256: row.sha256.trim() }
                    : null;
            },
            downloadUrl: (path) => downloadUrl(path, origin),
        },
        blenderDevelopment: {
            downloadCatalog: () =>
                readView(
                    c,
                    'blender_development_download_catalog',
                    BlenderDevelopmentCatalogSchema,
                ),
            downloadUrl: (path) => downloadUrl(path, origin),
        },
        renders: {
            renders: () =>
                readView(c, 'render_catalog', RenderCatalogEntrySchema.array()),
        },
        creationRenders: {
            renders: () =>
                readView(
                    c,
                    'creation_render_catalog',
                    CreationRenderCatalogEntrySchema.array(),
                ),
        },
        products: {
            async catalog(project) {
                const db = await useDatabase(c);
                const { rows } = await db.query<{ data: string }>({
                    text: 'SELECT data::text AS data FROM release_catalog WHERE project_slug = $1',
                    values: [project],
                });
                const row = rows[0];
                return row
                    ? ProductCatalogSchema.parse(JSON.parse(row.data))
                    : null;
            },
            downloadUrl: (path) => downloadUrl(path, origin),
        },
    };
}

type CatalogView =
    | 'sacr_download_catalog'
    | 'blender_development_download_catalog'
    | 'render_catalog'
    | 'creation_render_catalog';

/** Reads the JSON `data` column of a catalog view's first row and parses it with `schema`. */
async function readView<T extends z.ZodType>(
    c: Context<AppEnv>,
    view: CatalogView,
    schema: T,
): Promise<z.output<T>> {
    const db = await useDatabase(c);
    const { rows } = await db.query<{ data: string }>(
        `SELECT data::text AS data FROM ${view} LIMIT 1`,
    );
    const row = rows[0];
    if (!row) throw new Error(`The ${view} view is empty`);
    return schema.parse(JSON.parse(row.data));
}
