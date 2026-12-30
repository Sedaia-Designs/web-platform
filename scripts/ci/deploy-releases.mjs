// Deploys every Cloudflare Worker whose version was bumped: its package.json `version` differs from
// the version its live deployment was tagged with. Run by CI (.forgejo/workflows/ci.yml) on pushes
// to main, after every check has passed:
//
//   node scripts/ci/deploy-releases.mjs [--dry-run]
//
// Each deploy is tagged `v<version>` (`wrangler deploy --tag`), so a release that failed or was
// held back is retried on the next push to main, and a Worker deployed by hand without a tag is
// deployed once. Releasing is bumping the version: see docs/releasing.md.
//
// `api-worker` is held back while a migration is pending (database/pending-migrations.mjs), since
// it would run against a schema production doesn't have yet. The other Workers still deploy.
//
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the environment. Exits 1 when any deploy
// failed or was held back, after trying all of them.

import { spawnSync } from 'node:child_process';
import { DEPLOYABLE, projectVersion, versionTag } from './releases.mjs';

const dryRun = process.argv.includes('--dry-run');
const commit = run('git', ['rev-parse', 'HEAD']).stdout.trim();

const results = [];
for (const project of DEPLOYABLE) {
    results.push({ name: project.name, ...release(project) });
}

console.log('\nRelease summary');
for (const { name, outcome, detail } of results) {
    console.log(`  ${name}: ${outcome}${detail ? ` (${detail})` : ''}`);
}
if (results.some(({ outcome }) => outcome === 'failed' || outcome === 'held')) {
    process.exit(1);
}

function release({ name, root, smoke }) {
    const version = projectVersion(root);
    const tag = versionTag(version);
    const live = liveTag(root);
    if (live === tag) return { outcome: 'up to date', detail: tag };
    const change = `${live ?? 'untagged'} -> ${tag}`;

    if (name === 'api-worker') {
        const pending = spawnSync('node', ['database/pending-migrations.mjs'], {
            stdio: 'inherit',
        });
        if (pending.status !== 0) {
            return {
                outcome: 'held',
                detail: `${change}: a migration is not in production yet; apply it and record it in database/production-ledger.mjs`,
            };
        }
    }

    console.log(`\n::group::Deploy ${name} ${change}`);
    const args = [
        'nx',
        'run',
        `${name}:deploy`,
        '--',
        `--tag=${tag}`,
        `--message=${tag} ${commit}`,
    ];
    if (dryRun) args.push('--dry-run');
    const deploy = spawnSync('npx', args, { stdio: 'inherit' });
    console.log('::endgroup::');
    if (deploy.status !== 0) {
        return {
            outcome: 'failed',
            detail: `${change}: exit ${deploy.status}`,
        };
    }

    if (smoke && !dryRun) {
        const check = spawnSync(
            'npx',
            ['nx', 'run', `${name}:smoke`, `--url=${smoke}`],
            { stdio: 'inherit' },
        );
        if (check.status !== 0) {
            return {
                outcome: 'failed',
                detail: `${change}: deployed, but the smoke check failed; roll back with \`wrangler rollback\``,
            };
        }
    }
    return { outcome: dryRun ? 'dry run' : 'deployed', detail: change };
}

/** The version tag of the Worker's live version, or null when it has none or was never deployed. */
function liveTag(root) {
    const deployments = wrangler(root, 'deployments', 'list', '--json');
    if (!deployments) return null;
    const latest = JSON.parse(deployments)
        .sort((left, right) => left.created_on.localeCompare(right.created_on))
        .at(-1);
    const version = latest?.versions
        ?.slice()
        .sort((left, right) => right.percentage - left.percentage)[0];
    if (!version) return null;
    const view = wrangler(
        root,
        'versions',
        'view',
        version.version_id,
        '--json',
    );
    return (view && JSON.parse(view).annotations?.['workers/tag']) || null;
}

function wrangler(cwd, ...args) {
    const result = run('npx', ['wrangler', ...args], {
        cwd,
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    });
    // A Worker that has never been deployed has no deployments to read
    return result.status === 0 ? result.stdout : null;
}

function run(command, args, options = {}) {
    return spawnSync(command, args, { encoding: 'utf8', ...options });
}
