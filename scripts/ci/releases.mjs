// The Workers CI releases, and how their versions are read. A project's version is its
// package.json `version` (semver); its deploys are tagged `v<version>`. See docs/releasing.md.

import { readFileSync } from 'node:fs';

/** Deployable projects, API first: the sites and the monitor bind to or call it. */
export const DEPLOYABLE = [
    {
        name: 'api-worker',
        root: 'services/api-worker',
        smoke: 'https://api.sedaia-designs.org',
    },
    { name: '@sedaia/sedaia-admin', root: 'frontends/sedaia-admin' },
    { name: '@sedaia/business-svelte', root: 'frontends/business-svelte' },
    { name: '@sedaia/portfolio-svelte', root: 'frontends/portfolio-svelte' },
    { name: '@sedaia/docs', root: 'frontends/docs' },
    { name: 'uptime-worker', root: 'services/uptime-worker' },
    { name: 'backup-worker', root: 'services/backup-worker' },
];

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** A project's version from its package.json text, or from the file in its root. */
export function projectVersion(root, packageJson) {
    const text = packageJson ?? readFileSync(`${root}/package.json`, 'utf8');
    const { version } = JSON.parse(text);
    if (!SEMVER.test(version ?? '')) {
        throw new Error(
            `${root}/package.json has no semver version: ${version}`,
        );
    }
    return version;
}

export function versionTag(version) {
    return `v${version}`;
}

/** Negative, zero or positive as left is lower than, equal to or higher than right. */
export function compareVersions(left, right) {
    const [, ...a] = SEMVER.exec(left);
    const [, ...b] = SEMVER.exec(right);
    for (let index = 0; index < 3; index++) {
        const difference = Number(a[index]) - Number(b[index]);
        if (difference) return difference;
    }
    // A prerelease sorts before its release; prereleases compare as text
    if (a[3] === b[3]) return 0;
    if (a[3] === undefined) return 1;
    if (b[3] === undefined) return -1;
    return a[3].localeCompare(b[3], 'en', { numeric: true });
}
