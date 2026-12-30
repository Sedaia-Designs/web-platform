// How the analytics page writes its figures: counts in full below 10,000 and compact above
// (12.9K), bytes in decimal units like Cloudflare's dashboard (1.4 GB), and UTC days.

const FULL = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const COMPACT = new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
});

/** A count: `1,284` in full under 10,000, `12.9K` from there. */
export function formatCount(value: number): string {
    return Math.abs(value) < 10_000
        ? FULL.format(value)
        : COMPACT.format(value);
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

/** A size in decimal units: `512 B`, `3.4 MB`, `12 GB`. */
export function formatBytes(bytes: number): string {
    let value = bytes;
    let unit = 0;
    while (Math.abs(value) >= 1000 && unit < BYTE_UNITS.length - 1) {
        value /= 1000;
        unit++;
    }
    const digits = unit === 0 || Math.abs(value) >= 10 ? 0 : 1;
    return `${value.toFixed(digits)} ${BYTE_UNITS[unit]}`;
}

/** A UTC day as `Dec 26`. */
export function formatDay(day: string): string {
    return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
}

/** A UTC day as `Dec 26, 2026`. */
export function formatDayLong(day: string): string {
    return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    });
}
