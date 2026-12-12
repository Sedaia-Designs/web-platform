/** Values substituted into a project's git tag format. */
export interface GitTagValues {
    /** Release version without the branch prefix, e.g. `5.1.0`. */
    version: string;
    /** Branch prefix letter, e.g. `B`. */
    prefix: string;
    /** Branch key, e.g. `stable`. */
    branch: string;
}

/**
 * Builds a release's git tag from its project's `git_tag_format`, replacing `{version}`, then
 * `{prefix}`, then `{branch}`, the same way the `release_catalog` view does.
 */
export function gitTag(
    format: string,
    { version, prefix, branch }: GitTagValues,
): string {
    return format
        .replaceAll('{version}', version)
        .replaceAll('{prefix}', prefix)
        .replaceAll('{branch}', branch);
}
