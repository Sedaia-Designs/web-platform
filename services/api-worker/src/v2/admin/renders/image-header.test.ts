// Specs for readImageHeader and hasSize, against small real files and headers built byte by byte.
import { describe, expect, it } from 'vitest';
import { hasSize, readImageHeader, type ImageHeader } from './image-header.ts';

/** 12 × 5 files saved by Pillow 12. */
const REAL = {
    png: 'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAFCAIAAAD+GJp4AAAAFElEQVR4nGM8YWTEQAgwEVRBf0UA22ABNgaIMCgAAAAASUVORK5CYII=',
    webp: 'UklGRjQAAABXRUJQVlA4ICgAAACQAQCdASoMAAUAAsBMJaACdLoAA5gA/ulpHXeLTFD/zNH6TfSbuYAA',
    avif: 'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAJQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAADAAAAAUAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAALW1kYXQSAAoIGAyuNEBDQaEyFxxHh4Xd0000wsAAALCfzl51tp5kEYNQ',
};

function fromBase64(base64: string): Uint8Array {
    return new Uint8Array(Buffer.from(base64, 'base64'));
}

function bytes(...parts: (number[] | Uint8Array | string)[]): Uint8Array {
    const arrays = parts.map((part) =>
        typeof part === 'string'
            ? new TextEncoder().encode(part)
            : Uint8Array.from(part),
    );
    const out = new Uint8Array(arrays.reduce((sum, a) => sum + a.length, 0));
    let at = 0;
    for (const a of arrays) {
        out.set(a, at);
        at += a.length;
    }
    return out;
}

const u16 = (n: number) => [n >> 8, n & 0xff];
const u32 = (n: number) => [
    n >>> 24,
    (n >> 16) & 0xff,
    (n >> 8) & 0xff,
    n & 0xff,
];
const u24le = (n: number) => [n & 0xff, (n >> 8) & 0xff, n >> 16];

/** A big-endian TIFF block with one IFD entry: the orientation. */
function exif(orientation: number) {
    return bytes(
        'MM',
        [0, 42],
        u32(8),
        u16(1),
        u16(0x0112),
        u16(3),
        u32(1),
        u16(orientation),
        [0, 0],
        u32(0),
    );
}

/** A JPEG up to its frame header, with an Exif segment when given an orientation. */
function jpeg(width: number, height: number, orientation?: number) {
    const app0 = bytes(
        [0xff, 0xe0],
        u16(16),
        'JFIF\0',
        [1, 1, 0],
        u16(1),
        u16(1),
        [0, 0],
    );
    const app1 =
        orientation === undefined
            ? bytes()
            : (() => {
                  const payload = bytes('Exif\0\0', exif(orientation));
                  return bytes([0xff, 0xe1], u16(payload.length + 2), payload);
              })();
    const sof = bytes(
        [0xff, 0xc0],
        u16(17),
        [8],
        u16(height),
        u16(width),
        [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
    );
    return bytes([0xff, 0xd8], app0, app1, sof, [0xff, 0xda]);
}

function box(type: string, ...payload: (number[] | Uint8Array | string)[]) {
    const body = bytes(...payload);
    return bytes(u32(body.length + 8), type, body);
}

/**
 * An AVIF whose primary item (1) has the given properties, and whose second item (2), such as a
 * grid tile, has a smaller `ispe` that must be ignored.
 */
function avif(primary: Uint8Array[]) {
    const tile = box('ispe', u32(0), u32(64), u32(64));
    const ipco = box('ipco', tile, ...primary);
    const primaryIndices = primary.map((_, n) => n + 2);
    const ipma = box('ipma', u32(0), u32(2), u16(2), [1, 1], u16(1), [
        primaryIndices.length,
        ...primaryIndices,
    ]);
    const meta = box(
        'meta',
        u32(0),
        box('pitm', u32(0), u16(1)),
        box('iprp', ipco, ipma),
    );
    return bytes(
        box('ftyp', 'avif', u32(0), 'mif1', 'avif'),
        meta,
        box('mdat', [0, 0, 0, 0]),
    );
}

/** Where a four-letter box type first appears in a file. */
function offsetOf(file: Uint8Array, type: string): number {
    return Buffer.from(file).indexOf(type);
}

const ispe = (width: number, height: number) =>
    box('ispe', u32(0), u32(width), u32(height));

function header(file: Uint8Array): ImageHeader {
    const result = readImageHeader(file);
    if (result.status !== 'found')
        throw new Error(`Not found: ${result.status}`);
    return result.header;
}

describe('readImageHeader', () => {
    it.each([
        ['png', 'image/png'],
        ['webp', 'image/webp'],
        ['avif', 'image/avif'],
    ] as const)('reads a real %s file', (name, contentType) => {
        expect(header(fromBase64(REAL[name]))).toEqual({
            contentType,
            width: 12,
            height: 5,
            mayBeTurned: false,
        });
    });

    it('reads a JPEG frame header after its other segments', () => {
        expect(header(jpeg(3840, 2160))).toEqual({
            contentType: 'image/jpeg',
            width: 3840,
            height: 2160,
            mayBeTurned: false,
        });
    });

    it.each([5, 6, 7, 8])(
        'marks a JPEG with orientation %i as turned',
        (orientation) => {
            expect(header(jpeg(3840, 2160, orientation)).mayBeTurned).toBe(
                true,
            );
        },
    );

    it.each([1, 3])(
        'leaves a JPEG with orientation %i upright',
        (orientation) => {
            expect(header(jpeg(3840, 2160, orientation)).mayBeTurned).toBe(
                false,
            );
        },
    );

    it('marks a PNG with an eXIf chunk that turns it', () => {
        const png = fromBase64(REAL.png);
        const tiff = exif(6);
        const chunk = bytes(u32(tiff.length), 'eXIf', tiff, u32(0));
        // After IHDR (8 + 25 bytes), before IDAT
        const turned = bytes(png.subarray(0, 33), chunk, png.subarray(33));

        expect(header(turned)).toMatchObject({
            width: 12,
            height: 5,
            mayBeTurned: true,
        });
    });

    it('reads a lossless WebP', () => {
        const bits = (1920 - 1) | ((1080 - 1) << 14);
        const file = bytes(
            'RIFF',
            u32(0),
            'WEBP',
            'VP8L',
            u32(0),
            [0x2f],
            [bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, bits >>> 24],
            new Uint8Array(8),
        );

        expect(header(file)).toMatchObject({
            width: 1920,
            height: 1080,
            mayBeTurned: false,
        });
    });

    it('reads an extended WebP, turnable only when it has EXIF', () => {
        const extended = (flags: number) =>
            bytes(
                'RIFF',
                u32(0),
                'WEBP',
                'VP8X',
                u32(10),
                [flags, 0, 0, 0],
                u24le(320 - 1),
                u24le(213 - 1),
                new Uint8Array(4),
            );

        expect(header(extended(0x10))).toMatchObject({
            width: 320,
            height: 213,
            mayBeTurned: false,
        });
        expect(header(extended(0x08)).mayBeTurned).toBe(true);
    });

    it("reads an AVIF's primary item, not another item's size", () => {
        expect(header(avif([ispe(4000, 2250)]))).toEqual({
            contentType: 'image/avif',
            width: 4000,
            height: 2250,
            mayBeTurned: false,
        });
    });

    it('applies an AVIF rotation of a quarter turn, but not a half turn', () => {
        expect(
            header(avif([ispe(4000, 2250), box('irot', [1])])),
        ).toMatchObject({ width: 2250, height: 4000 });
        expect(
            header(avif([ispe(4000, 2250), box('irot', [2])])),
        ).toMatchObject({ width: 4000, height: 2250 });
    });

    it("applies an AVIF's clean aperture crop", () => {
        const clap = box(
            'clap',
            u32(3840),
            u32(1),
            u32(2160),
            u32(1),
            u32(0),
            u32(1),
            u32(0),
            u32(1),
        );

        expect(header(avif([ispe(4000, 2250), clap]))).toMatchObject({
            width: 3840,
            height: 2160,
        });
    });

    it('asks for more bytes at every point before the header ends', () => {
        for (const file of [
            fromBase64(REAL.png),
            fromBase64(REAL.webp),
            fromBase64(REAL.avif),
            jpeg(10, 10, 6),
        ]) {
            let n = 0;
            while (readImageHeader(file.subarray(0, n)).status === 'incomplete')
                n++;
            expect(readImageHeader(file.subarray(0, n)).status).toBe('found');
        }
    });

    it('refuses a file of another format', () => {
        expect(
            readImageHeader(bytes('GIF89a', new Uint8Array(20))).status,
        ).toBe('unknown');
        expect(readImageHeader(bytes('not an image at all')).status).toBe(
            'unknown',
        );
    });

    it('refuses an ISO media file that is not AVIF', () => {
        const heic = bytes(
            box('ftyp', 'heic', u32(0), 'mif1', 'heic'),
            box('meta', u32(0)),
        );

        expect(readImageHeader(heic).status).toBe('unknown');
    });

    it('refuses a WebP whose first chunk is broken', () => {
        const file = bytes(
            'RIFF',
            u32(0),
            'WEBP',
            'VP8 ',
            u32(0),
            new Uint8Array(3),
            [1, 2, 3],
            new Uint8Array(4),
        );

        expect(readImageHeader(file).status).toBe('unknown');
    });

    it('waits for the rest of an AVIF meta box, but refuses a box inside it that runs past it', () => {
        const longMeta = avif([ispe(4000, 2250)]);
        longMeta.set(u32(0xffff), offsetOf(longMeta, 'meta') - 4);
        expect(readImageHeader(longMeta).status).toBe('incomplete');

        const longPitm = avif([ispe(4000, 2250)]);
        longPitm.set(u32(0xffff), offsetOf(longPitm, 'pitm') - 4);
        expect(readImageHeader(longPitm).status).toBe('unknown');
    });

    it('ignores a broken EXIF block', () => {
        const app1 = bytes(
            [0xff, 0xe1],
            u16(16),
            'Exif\0\0',
            'MM',
            [0, 42],
            u32(9999),
        );
        const file = bytes(
            [0xff, 0xd8],
            app1,
            [0xff, 0xc0],
            u16(17),
            [8],
            u16(100),
            u16(200),
            new Uint8Array(10),
        );

        expect(header(file)).toMatchObject({
            width: 200,
            height: 100,
            mayBeTurned: false,
        });
    });
});

describe('hasSize', () => {
    const upright = {
        contentType: 'image/jpeg',
        width: 3840,
        height: 2160,
        mayBeTurned: false,
    } as const;

    it('matches the same size only', () => {
        expect(hasSize(upright, 3840, 2160)).toBe(true);
        expect(hasSize(upright, 2160, 3840)).toBe(false);
    });

    it('matches either way round when the file may be turned', () => {
        const turned = { ...upright, mayBeTurned: true };
        expect(hasSize(turned, 2160, 3840)).toBe(true);
        expect(hasSize(turned, 3840, 2160)).toBe(true);
        expect(hasSize(turned, 1920, 1080)).toBe(false);
    });
});
