// Checks a pull request's version bumps against what it changes. Run by CI on pull requests:
//
//   BASE_SHA=<the PR's base commit> node scripts/ci/check-version-bumps.mjs
//
// For every Worker CI releases (releases.mjs):
// - a version that isn't semver, or is lower than the base's, fails the check;
// - a Worker the PR affects (its files, or a package it uses, per Nx) without a version bump gets a
//   warning: merged as it is, the change waits until a later bump releases it;
// - a bump is listed, as the release merging the PR will deploy.

import { execFileSync, spawnSync } from 'node:child_process';
import { DEPLOYABLE, compareVersions, projectVersion } from './releases.mjs';

const base = process.env.BASE_SHA;
if (!base) {
    console.error('Set BASE_SHA to the pull request base commit');
    process.exit(2);
}

const affected = new Set(
    JSON.parse(
        execFileSync(
            'npx',
            [
                'nx',
                'show',
                'projects',
                '--affected',
                `--base=${base}`,
                '--head=HEAD',
                '--json',
            ],
            { encoding: 'utf8' },
        ),
    ),
);

let failed = false;
for (const { name, root } of DEPLOYABLE) {
    let head;
    try {
        head = projectVersion(root);
    } catch (error) {
        console.log(`::error file=${root}/package.json::${error.message}`);
        failed = true;
        continue;
    }
    const before = spawnSync('git', ['show', `${base}:${root}/package.json`], {
        encoding: 'utf8',
    });
    const previous =
        before.status === 0 ? projectVersion(root, before.stdout) : null;

    if (previous && compareVersions(head, previous) < 0) {
        console.log(
            `::error file=${root}/package.json::${name} goes from ${previous} down to ${head}`,
        );
        failed = true;
    } else if (previous !== head) {
        console.log(
            `${name}: ${previous ?? 'new'} -> ${head}, released when this merges`,
        );
    } else if (affected.has(name)) {
        console.log(
            `::warning file=${root}/package.json::${name} is affected but stays at ${head}; bump its version to release the change when this merges`,
        );
    }
}
process.exit(failed ? 1 : 0);
