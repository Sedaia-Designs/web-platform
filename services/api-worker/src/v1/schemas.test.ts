// The /v1 response types in @sedaia/types are written by hand. These checks fail the
// typecheck when one stops matching what its schema produces.
import type { z } from '@hono/zod-openapi';
import type {
    BlenderDevelopmentArtifact,
    BlenderDevelopmentCatalog,
    ErrorCode,
    ErrorResponse,
    HealthResponse,
    RenderCatalogEntry,
    SacrBranch,
    SacrBuild,
    SacrCatalog,
    SacrRelease,
} from '@sedaia/types/api/v1/responses';
import { describe, expectTypeOf, it } from 'vitest';
import { ErrorCodeSchema, ErrorResponseSchema } from '~/lib/errors';
import {
    BlenderDevelopmentArtifactSchema,
    BlenderDevelopmentCatalogSchema,
    HealthResponseSchema,
    RenderCatalogEntrySchema,
    SacrBranchSchema,
    SacrBuildSchema,
    SacrCatalogSchema,
    SacrReleaseSchema,
} from '~/v1/schemas';

describe('the shared /v1 response types', () => {
    it('match the response schemas', () => {
        expectTypeOf<
            z.infer<typeof HealthResponseSchema>
        >().toEqualTypeOf<HealthResponse>();
        expectTypeOf<
            z.infer<typeof ErrorCodeSchema>
        >().toEqualTypeOf<ErrorCode>();
        expectTypeOf<
            z.infer<typeof ErrorResponseSchema>
        >().toEqualTypeOf<ErrorResponse>();
        expectTypeOf<
            z.infer<typeof SacrBuildSchema>
        >().toEqualTypeOf<SacrBuild>();
        expectTypeOf<
            z.infer<typeof SacrReleaseSchema>
        >().toEqualTypeOf<SacrRelease>();
        expectTypeOf<
            z.infer<typeof SacrBranchSchema>
        >().toEqualTypeOf<SacrBranch>();
        expectTypeOf<
            z.infer<typeof SacrCatalogSchema>
        >().toEqualTypeOf<SacrCatalog>();
        expectTypeOf<
            z.infer<typeof BlenderDevelopmentArtifactSchema>
        >().toEqualTypeOf<BlenderDevelopmentArtifact>();
        expectTypeOf<
            z.infer<typeof BlenderDevelopmentCatalogSchema>
        >().toEqualTypeOf<BlenderDevelopmentCatalog>();
        expectTypeOf<
            z.infer<typeof RenderCatalogEntrySchema>
        >().toEqualTypeOf<RenderCatalogEntry>();
    });
});
