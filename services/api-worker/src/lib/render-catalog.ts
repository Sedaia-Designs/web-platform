import { InvalidRequestException } from './errors.ts';

/**
 * Reads the `n` of `/creations/renders/latest/{n}`. Accepts what Kotlin's `toIntOrNull()` did: an
 * optional sign, then digits within `Int` range, and nothing below zero.
 *
 * @throws InvalidRequestException when `raw` isn't such a number
 */
export function parseRenderCount(raw: string): number {
    const n = /^[+-]?[0-9]+$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(n) || n < 0 || n > 2_147_483_647) {
        throw new InvalidRequestException('n must be a nonnegative integer');
    }
    return n;
}

/** A copy of `renders` sorted by `publishDate`, newest first. Equal dates keep their order. */
export function newestFirst<T extends { publishDate: string }>(
    renders: readonly T[],
): T[] {
    return renders.toSorted((a, b) =>
        a.publishDate < b.publishDate
            ? 1
            : a.publishDate > b.publishDate
              ? -1
              : 0,
    );
}
