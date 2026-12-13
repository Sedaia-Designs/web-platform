import type {
    ProductBranch,
    ProductBuild,
    ProductCatalog,
    ProductRelease,
} from '@sedaia/types/api/v2/responses';
import { z } from 'zod';

/** One published build in the `release_catalog` view. */
export const ProductBuildSchema = z.object({
    buildKey: z.string(),
    label: z.string(),
    notes: z.string().nullable(),
    fileName: z.string(),
    path: z.string(),
    sizeBytes: z.number().int(),
    sha256: z.string(),
    contentType: z.string().nullable(),
}) satisfies z.ZodType<ProductBuild>;

/** One published release in the `release_catalog` view. */
export const ProductReleaseSchema = z.object({
    id: z.string(),
    version: z.string(),
    displayVersion: z.string(),
    major: z.string(),
    productName: z.string(),
    publishDate: z.string().nullable(),
    requiresVersion: z.string().nullable(),
    requiresVersionBasis: z.enum(['stated', 'current at release']).nullable(),
    license: z.string().nullable(),
    gitTag: z.string(),
    changelog: z.string(),
    notes: z.string(),
    labels: z.array(z.enum(['latest', 'recommended', 'lts', 'deprecated'])),
    builds: z.array(ProductBuildSchema),
}) satisfies z.ZodType<ProductRelease>;

export const ProductBranchSchema = z.object({
    key: z.string(),
    prefix: z.string(),
    description: z.string(),
    releases: z.array(ProductReleaseSchema),
}) satisfies z.ZodType<ProductBranch>;

/** The `data` column of one `release_catalog` row, as `GET /v2/products/{project}` serves it. */
export const ProductCatalogSchema = z.object({
    slug: z.string(),
    name: z.string(),
    targetSoftware: z.string().nullable(),
    repositoryUrl: z.string().nullable(),
    branches: z.array(ProductBranchSchema),
}) satisfies z.ZodType<ProductCatalog>;
