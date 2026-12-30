import type { RENDER_IMAGE_TYPES } from '~/v2/admin/constants.ts';

/** A format a render's image can be in, by content type. */
export type ImageFormat = keyof typeof RENDER_IMAGE_TYPES;

/** What an image file's header says about it. */
export interface ImageHeader {
    contentType: ImageFormat;
    /** The width it's shown at: an AVIF's crop and rotation are applied. */
    width: number;
    height: number;
    /**
     * Whether the file has, or may have, an EXIF orientation that turns it a quarter, so a
     * browser may show it with its width and height swapped. Browsers differ on which formats'
     * EXIF they apply, so either size is taken as right.
     */
    mayBeTurned: boolean;
}

/**
 * - `found`: the header was read
 * - `incomplete`: the bytes so far are the start of a known format, but more are needed
 * - `unknown`: not a format a render can have, or a broken header
 */
export type HeaderResult =
    | { status: 'found'; header: ImageHeader }
    | { status: 'incomplete' }
    | { status: 'unknown' };

const INCOMPLETE = { status: 'incomplete' } as const;
const UNKNOWN = { status: 'unknown' } as const;

/**
 * Reads an AVIF, PNG, JPEG or WebP file's format and size from its first bytes, without decoding
 * it. Call it again with more bytes while it answers `incomplete`.
 */
export function readImageHeader(bytes: Uint8Array): HeaderResult {
    if (bytes.length < 16) return INCOMPLETE;
    const b = new Bytes(bytes);
    try {
        if (b.matches(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
            return readPng(b);
        }
        if (b.matches(0, [0xff, 0xd8, 0xff])) return readJpeg(b);
        if (b.ascii(0, 4) === 'RIFF' && b.ascii(8, 4) === 'WEBP') {
            return readWebp(b);
        }
        if (b.ascii(4, 4) === 'ftyp') return readAvif(b);
        return UNKNOWN;
    } catch (error) {
        // A size or offset in the file pointed past the bytes it claimed to have
        if (error instanceof RangeError) return UNKNOWN;
        throw error;
    }
}

/** Whether a header's size is `width` × `height`, either way round when it may be turned. */
export function hasSize(
    header: ImageHeader,
    width: number,
    height: number,
): boolean {
    if (header.width === width && header.height === height) return true;
    return (
        header.mayBeTurned && header.width === height && header.height === width
    );
}

function found(
    contentType: ImageFormat,
    width: number,
    height: number,
    mayBeTurned = false,
): HeaderResult {
    if (width <= 0 || height <= 0) return UNKNOWN;
    return {
        status: 'found',
        header: { contentType, width, height, mayBeTurned },
    };
}

/** IHDR holds the size; an `eXIf` chunk, which must come before the pixels, the orientation. */
function readPng(b: Bytes): HeaderResult {
    if (b.ascii(12, 4) !== 'IHDR') return UNKNOWN;
    if (b.length < 24) return INCOMPLETE;
    const width = b.u32(16);
    const height = b.u32(20);

    let turned = false;
    let offset = 8;
    for (;;) {
        if (offset + 8 > b.length) return INCOMPLETE;
        const length = b.u32(offset);
        const type = b.ascii(offset + 4, 4);
        if (type === 'IDAT' || type === 'IEND') break;
        if (type === 'eXIf') {
            const end = offset + 8 + length;
            if (end > b.length) return INCOMPLETE;
            turned = exifTurns(b.slice(offset + 8, end));
        }
        offset += 12 + length;
    }
    return found('image/png', width, height, turned);
}

/** The first frame header (SOFn) holds the size; an Exif APP1 segment before it the orientation. */
function readJpeg(b: Bytes): HeaderResult {
    let turned = false;
    let offset = 2;
    for (;;) {
        if (offset + 4 > b.length) return INCOMPLETE;
        if (b.u8(offset) !== 0xff) return UNKNOWN;
        const marker = b.u8(offset + 1);
        // Fill bytes before a marker
        if (marker === 0xff) {
            offset += 1;
            continue;
        }
        // Markers without a length
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
            offset += 2;
            continue;
        }
        // The image data or its end, before any frame header
        if (marker === 0xd9 || marker === 0xda) return UNKNOWN;

        const length = b.u16(offset + 2);
        if (length < 2) return UNKNOWN;
        const start = offset + 4;
        const end = offset + 2 + length;

        if (isFrameHeader(marker)) {
            if (start + 5 > b.length) return INCOMPLETE;
            return found(
                'image/jpeg',
                b.u16(start + 3),
                b.u16(start + 1),
                turned,
            );
        }
        if (marker === 0xe1) {
            if (end > b.length) return INCOMPLETE;
            if (b.ascii(start, 6) === 'Exif\0\0') {
                turned = exifTurns(b.slice(start + 6, end));
            }
        }
        offset = end;
    }
}

/** SOF0–SOF15, leaving out DHT (C4), JPG (C8) and DAC (CC), which share the range. */
function isFrameHeader(marker: number): boolean {
    return (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
    );
}

/**
 * The first chunk holds the size, in one of three layouts. An extended (VP8X) file can carry EXIF,
 * usually at its end, so one that says it has some may be turned.
 */
function readWebp(b: Bytes): HeaderResult {
    if (b.length < 30) return INCOMPLETE;
    const chunk = b.ascii(12, 4);
    if (chunk === 'VP8 ') {
        if (!b.matches(23, [0x9d, 0x01, 0x2a])) return UNKNOWN;
        return found('image/webp', b.u16le(26) & 0x3fff, b.u16le(28) & 0x3fff);
    }
    if (chunk === 'VP8L') {
        if (b.u8(20) !== 0x2f) return UNKNOWN;
        const bits = b.u32le(21);
        return found(
            'image/webp',
            (bits & 0x3fff) + 1,
            ((bits >>> 14) & 0x3fff) + 1,
        );
    }
    if (chunk === 'VP8X') {
        const hasExif = (b.u8(20) & 0x08) !== 0;
        return found('image/webp', b.u24le(24) + 1, b.u24le(27) + 1, hasExif);
    }
    return UNKNOWN;
}

/**
 * An AVIF is an ISO media file whose `meta` box describes its primary item: `ispe` its encoded
 * size, then `clap` crops it and `irot` turns it, both of which browsers apply.
 */
function readAvif(b: Bytes): HeaderResult {
    let offset = 0;
    for (;;) {
        const box = b.box(offset, Number.POSITIVE_INFINITY);
        if (box === null) return INCOMPLETE;
        if (offset === 0) {
            if (box.type !== 'ftyp') return UNKNOWN;
            if (box.end > b.length) return INCOMPLETE;
            if (!isAvifBrand(b, box)) return UNKNOWN;
        }
        if (box.type === 'meta') {
            if (box.end > b.length) return INCOMPLETE;
            return readAvifMeta(b, box.start + 4, box.end);
        }
        offset = box.end;
    }
}

function isAvifBrand(b: Bytes, ftyp: Box): boolean {
    const brands = [b.ascii(ftyp.start, 4)];
    for (let at = ftyp.start + 8; at + 4 <= ftyp.end; at += 4) {
        brands.push(b.ascii(at, 4));
    }
    return brands.includes('avif') || brands.includes('avis');
}

function readAvifMeta(b: Bytes, start: number, end: number): HeaderResult {
    const meta = b.children(start, end);
    const pitm = meta.find((box) => box.type === 'pitm');
    const iprp = meta.find((box) => box.type === 'iprp');
    if (!pitm || !iprp) return UNKNOWN;
    const primary =
        b.u8(pitm.start) === 0 ? b.u16(pitm.start + 4) : b.u32(pitm.start + 4);

    const iprpChildren = b.children(iprp.start, iprp.end);
    const ipco = iprpChildren.find((box) => box.type === 'ipco');
    if (!ipco) return UNKNOWN;
    const properties = b.children(ipco.start, ipco.end);

    // ipma links each item to its properties, by their 1-based place in ipco
    const indices: number[] = [];
    for (const ipma of iprpChildren.filter((box) => box.type === 'ipma')) {
        const version = b.u8(ipma.start);
        const wideIndex = (b.u24(ipma.start + 1) & 1) !== 0;
        let at = ipma.start + 4;
        const items = b.u32(at);
        at += 4;
        for (let item = 0; item < items; item++) {
            const id = version < 1 ? b.u16(at) : b.u32(at);
            at += version < 1 ? 2 : 4;
            const count = b.u8(at);
            at += 1;
            for (let n = 0; n < count; n++) {
                const index = wideIndex ? b.u16(at) & 0x7fff : b.u8(at) & 0x7f;
                at += wideIndex ? 2 : 1;
                if (id === primary) indices.push(index);
            }
        }
        if (at > ipma.end) return UNKNOWN;
    }
    const linked = indices.flatMap((index) =>
        index > 0 && index <= properties.length ? [properties[index - 1]!] : [],
    );

    const ispe = linked.find((box) => box.type === 'ispe');
    if (!ispe) return UNKNOWN;
    let width = b.u32(ispe.start + 4);
    let height = b.u32(ispe.start + 8);

    const clap = linked.find((box) => box.type === 'clap');
    if (clap) {
        width = Math.round(b.u32(clap.start) / b.u32(clap.start + 4));
        height = Math.round(b.u32(clap.start + 8) / b.u32(clap.start + 12));
    }
    const irot = linked.find((box) => box.type === 'irot');
    if (irot && (b.u8(irot.start) & 1) === 1) [width, height] = [height, width];

    return found('image/avif', width, height);
}

/**
 * Whether a TIFF-format EXIF block's orientation (5–8) turns the image a quarter. Browsers ignore
 * a broken block, so this does too.
 */
function exifTurns(tiff: Bytes): boolean {
    try {
        const orientation = readOrientation(tiff);
        return orientation >= 5 && orientation <= 8;
    } catch (error) {
        if (error instanceof RangeError) return false;
        throw error;
    }
}

/** The orientation tag in a TIFF-format EXIF block's first directory, or 1 (upright) without one. */
function readOrientation(tiff: Bytes): number {
    if (tiff.length < 8) return 1;
    const order = tiff.ascii(0, 2);
    if (order !== 'II' && order !== 'MM') return 1;
    const little = order === 'II';
    const ifd = little ? tiff.u32le(4) : tiff.u32(4);
    const entries = little ? tiff.u16le(ifd) : tiff.u16(ifd);
    for (let n = 0; n < entries; n++) {
        const at = ifd + 2 + n * 12;
        const tag = little ? tiff.u16le(at) : tiff.u16(at);
        if (tag === 0x0112)
            return little ? tiff.u16le(at + 8) : tiff.u16(at + 8);
    }
    return 1;
}

/** An ISO media box: its type, and where its contents start and end. */
interface Box {
    type: string;
    start: number;
    end: number;
}

/** Bounds-checked big- and little-endian reads; one past the end throws a `RangeError`. */
class Bytes {
    private readonly bytes: Uint8Array;
    private readonly view: DataView;

    constructor(bytes: Uint8Array) {
        this.bytes = bytes;
        this.view = new DataView(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength,
        );
    }

    get length() {
        return this.bytes.length;
    }

    slice(start: number, end: number) {
        if (end > this.length) throw new RangeError('Past the end');
        return new Bytes(this.bytes.subarray(start, end));
    }

    matches(at: number, expected: number[]) {
        return expected.every((byte, n) => this.bytes[at + n] === byte);
    }

    ascii(at: number, length: number) {
        if (at + length > this.length) throw new RangeError('Past the end');
        return String.fromCharCode(...this.bytes.subarray(at, at + length));
    }

    u8 = (at: number) => this.view.getUint8(at);
    u16 = (at: number) => this.view.getUint16(at);
    u16le = (at: number) => this.view.getUint16(at, true);
    u24 = (at: number) =>
        (this.view.getUint8(at) << 16) | this.view.getUint16(at + 1);
    u24le = (at: number) =>
        this.view.getUint16(at, true) | (this.view.getUint8(at + 2) << 16);
    u32 = (at: number) => this.view.getUint32(at);
    u32le = (at: number) => this.view.getUint32(at, true);

    /**
     * The box starting at `at`, or `null` when its header isn't all here yet. Its end may be past
     * the bytes read so far; it must not be past `limit`.
     */
    box(at: number, limit: number): Box | null {
        if (at + 8 > this.length) return null;
        let size = this.u32(at);
        const type = this.ascii(at + 4, 4);
        let header = 8;
        if (size === 1) {
            if (at + 16 > this.length) return null;
            size = this.u32(at + 8) * 2 ** 32 + this.u32(at + 12);
            header = 16;
        } else if (size === 0) {
            // Runs to the end of its parent, or of the file
            size = limit - at;
        }
        if (size < header || at + size > limit) {
            throw new RangeError('Box past its parent');
        }
        return { type, start: at + header, end: at + size };
    }

    /** The boxes inside `start`–`end`, which must all be here. */
    children(start: number, end: number): Box[] {
        if (end > this.length) throw new RangeError('Past the end');
        const boxes: Box[] = [];
        for (let at = start; at < end;) {
            const box = this.box(at, end);
            if (box === null) throw new RangeError('Past the end');
            boxes.push(box);
            at = box.end;
        }
        return boxes;
    }
}
