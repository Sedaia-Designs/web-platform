import type { ReleaseBuildSummary } from '~/types';

/** What a release row shows of its builds. */
export interface BuildTotals {
    /** Builds not scheduled for deletion. */
    count: number;
    /** The verified files' sizes added up, in bytes. */
    sizeBytes: number;
    /** Builds counted that have no verified file yet. */
    missing: number;
}

/** Totals over a release's builds, leaving out any scheduled for deletion. */
export function buildTotals(
    builds: readonly ReleaseBuildSummary[],
): BuildTotals {
    const kept = builds.filter((build) => build.deleteAfter === null);
    return {
        count: kept.length,
        sizeBytes: kept.reduce((sum, build) => sum + (build.sizeBytes ?? 0), 0),
        missing: kept.filter((build) => !build.uploaded).length,
    };
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** A size in bytes for display, in powers of 1024: `512 B`, `1.5 MB`, `12 MB`. */
export function formatBytes(bytes: number): string {
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < UNITS.length - 1) {
        value /= 1024;
        unit++;
    }
    // One decimal below 10, so small files keep their precision without long numbers
    const digits = unit === 0 || value >= 10 ? 0 : 1;
    return `${value.toFixed(digits).replace(/\.0$/, '')} ${UNITS[unit]}`;
}
