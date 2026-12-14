/**
 * A release version as `releases.version` stores it: semver core numbers without leading zeros,
 * and an optional prerelease of dot-separated, non-empty identifiers. No build metadata. The same
 * pattern as the table's check.
 */
export const VERSION_PATTERN =
    /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;

/** Longest version, prefix included. */
export const VERSION_MAX_LENGTH = 64;

/** Longest version of a marketplace listing recorded for a release, as `release_listing_versions` allows. */
export const LISTING_VERSION_MAX_LENGTH = 64;

/** The outcome of {@link normalizeVersion}. */
export type NormalizedVersion =
    { ok: true; version: string } | { ok: false; message: string };

/**
 * Turns a version as typed into one as stored. Versions are stored without their branch prefix,
 * so `R7.4.1` on a branch whose prefix is `R` becomes `7.4.1`; another branch's prefix is refused
 * rather than dropped, since it most likely means the wrong branch was picked.
 *
 * @param input The version as sent, already trimmed.
 * @param prefix The prefix of the branch the release is on.
 * @return The version without the prefix, or why it was refused.
 */
export function normalizeVersion(
    input: string,
    prefix: string,
): NormalizedVersion {
    let version = input;
    const lead = input.match(/^[A-Za-z]/)?.[0];
    if (lead !== undefined) {
        if (lead !== prefix) {
            return {
                ok: false,
                message: `Versions on this branch start with ${prefix} or a number, not ${lead}`,
            };
        }
        version = input.slice(1);
    }
    if (!VERSION_PATTERN.test(version)) {
        return {
            ok: false,
            message:
                'Must be a version like 7.4.1 or 1.0.0-beta.3: three numbers without leading zeros, and an optional prerelease',
        };
    }
    return { ok: true, version };
}

/** The version as shown, with its branch prefix: `R` and `7.4.1` give `R7.4.1`. */
export function displayVersion(prefix: string, version: string): string {
    return `${prefix}${version}`;
}

/** The major as shown, with its branch prefix: `R` and `7.4.1` give `R7`. */
export function displayMajor(prefix: string, version: string): string {
    return `${prefix}${version.match(/^[0-9]+/)?.[0] ?? ''}`;
}
