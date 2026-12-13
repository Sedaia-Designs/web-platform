// Version precedence, as the database's `release_version_sort` orders releases: numbers compare
// as numbers, a prerelease sorts below its release, and numeric prerelease parts compare as
// numbers (`beta.10` after `beta.9`), as semver specifies.

const NUMERIC = /^(0|[1-9]\d*)$/;

function prereleaseParts(version: string): string[] {
    const dash = version.indexOf('-');
    return dash === -1 ? [] : version.slice(dash + 1).split('.');
}

function coreParts(version: string): number[] {
    const dash = version.indexOf('-');
    const core = dash === -1 ? version : version.slice(0, dash);
    return core.split('.').map(Number);
}

function compareIdentifiers(a: string, b: string): number {
    const aNumeric = NUMERIC.test(a);
    const bNumeric = NUMERIC.test(b);
    if (aNumeric && bNumeric) return Math.sign(Number(a) - Number(b));
    // Numeric identifiers sort below alphanumeric ones
    if (aNumeric) return -1;
    if (bNumeric) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Compares two versions without their branch prefix (`7.4.1`, `1.0.0-beta.3`) by precedence:
 * negative when `a` comes first, positive when `b` does, 0 when equal.
 */
export function compareVersions(a: string, b: string): number {
    const aCore = coreParts(a);
    const bCore = coreParts(b);
    for (let i = 0; i < 3; i++) {
        const difference = (aCore[i] ?? 0) - (bCore[i] ?? 0);
        if (difference !== 0) return Math.sign(difference);
    }

    const aPre = prereleaseParts(a);
    const bPre = prereleaseParts(b);
    // A release sorts above any of its prereleases
    if (aPre.length === 0 || bPre.length === 0) {
        return Math.sign(bPre.length - aPre.length) || 0;
    }
    for (let i = 0; i < Math.min(aPre.length, bPre.length); i++) {
        const difference = compareIdentifiers(aPre[i], bPre[i]);
        if (difference !== 0) return difference;
    }
    return Math.sign(aPre.length - bPre.length);
}
