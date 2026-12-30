// Specs for fitWithin, with the editor's cases (frontends/sedaia-admin/src/images/variants.spec.ts), since
// an upload is refused when the two disagree.
import { describe, expect, it } from 'vitest';
import { RENDER_VARIANT_BOXES } from '~/v2/admin/constants.ts';
import { fitWithin } from './variants.ts';

const { preview, thumbnail } = RENDER_VARIANT_BOXES;

describe('fitWithin', () => {
    it('fits a 4K render within the preview and thumbnail boxes', () => {
        const image = { width: 3840, height: 2160 };
        expect(fitWithin(image, preview)).toEqual({
            width: 1920,
            height: 1080,
        });
        expect(fitWithin(image, thumbnail)).toEqual({
            width: 320,
            height: 180,
        });
    });

    it('fits a portrait image by its height', () => {
        expect(fitWithin({ width: 2160, height: 3840 }, preview)).toEqual({
            width: 607,
            height: 1080,
        });
    });

    it('never enlarges an image that already fits', () => {
        expect(fitWithin({ width: 800, height: 600 }, preview)).toEqual({
            width: 800,
            height: 600,
        });
    });

    it('shrinks an image that is too wide but not too tall', () => {
        expect(fitWithin({ width: 4000, height: 500 }, preview)).toEqual({
            width: 1920,
            height: 240,
        });
    });

    // Pillow: Image.new('RGB', (1001, 1000)).thumbnail((320, 320)) gives (320, 320)
    it('rounds the way Pillow does', () => {
        expect(fitWithin({ width: 1001, height: 1000 }, thumbnail)).toEqual({
            width: 320,
            height: 320,
        });
        expect(fitWithin({ width: 3000, height: 1999 }, thumbnail)).toEqual({
            width: 320,
            height: 213,
        });
    });

    it('keeps at least one pixel on a very thin image', () => {
        expect(fitWithin({ width: 10_000, height: 2 }, thumbnail)).toEqual({
            width: 320,
            height: 1,
        });
    });
});
