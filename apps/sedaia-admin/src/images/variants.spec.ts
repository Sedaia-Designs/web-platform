import { describe, expect, it } from 'vitest';
import { fitWithin, stepFraction, VARIANTS } from './variants';

describe('fitWithin', () => {
    it('fits a 4K render within the preview and thumbnail boxes', () => {
        const image = { width: 3840, height: 2160 };
        expect(fitWithin(image, VARIANTS.preview)).toEqual({
            width: 1920,
            height: 1080,
        });
        expect(fitWithin(image, VARIANTS.thumbnail)).toEqual({
            width: 320,
            height: 180,
        });
    });

    it('fits a portrait image by its height', () => {
        expect(
            fitWithin({ width: 2160, height: 3840 }, VARIANTS.preview),
        ).toEqual({ width: 607, height: 1080 });
    });

    it('never enlarges an image that already fits', () => {
        expect(
            fitWithin({ width: 800, height: 600 }, VARIANTS.preview),
        ).toEqual({ width: 800, height: 600 });
    });

    it('shrinks an image that is too wide but not too tall', () => {
        expect(
            fitWithin({ width: 4000, height: 500 }, VARIANTS.preview),
        ).toEqual({
            width: 1920,
            height: 240,
        });
    });

    // Pillow: Image.new('RGB', (1001, 1000)).thumbnail((320, 320)) gives (320, 320)
    it('rounds the way Pillow does', () => {
        expect(
            fitWithin({ width: 1001, height: 1000 }, VARIANTS.thumbnail),
        ).toEqual({
            width: 320,
            height: 320,
        });
        expect(
            fitWithin({ width: 3000, height: 1999 }, VARIANTS.thumbnail),
        ).toEqual({
            width: 320,
            height: 213,
        });
    });

    it('keeps at least one pixel on a very thin image', () => {
        expect(
            fitWithin({ width: 10_000, height: 2 }, VARIANTS.thumbnail),
        ).toEqual({
            width: 320,
            height: 1,
        });
    });
});

describe('stepFraction', () => {
    it('starts at 0 and grows with each step', () => {
        const fractions = [
            stepFraction('decode'),
            stepFraction('resize-preview'),
            stepFraction('encode-preview'),
            stepFraction('resize-thumbnail'),
            stepFraction('encode-thumbnail'),
        ];
        expect(fractions[0]).toBe(0);
        for (let i = 1; i < fractions.length; i++) {
            expect(fractions[i]).toBeGreaterThan(fractions[i - 1]!);
        }
        expect(fractions.at(-1)).toBeLessThan(1);
    });
});
