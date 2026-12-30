import { describe, expect, it } from 'vitest';
import { publishedVariantUrl } from './urls';

describe('publishedVariantUrl', () => {
    it('versions the variant by when it was last stored', () => {
        expect(
            publishedVariantUrl(
                '/2026/renders/camping/',
                'thumbnail',
                '2026-11-30T18:04:00+00:00',
            ),
        ).toBe(
            '/creations/2026/renders/camping/thumbnail.webp?v=2026-11-30T18%3A04%3A00%2B00%3A00',
        );
    });

    it('leaves the version off for a variant never stored through the API', () => {
        expect(
            publishedVariantUrl('/2026/renders/camping/', 'preview', null),
        ).toBe('/creations/2026/renders/camping/preview.webp');
    });
});
