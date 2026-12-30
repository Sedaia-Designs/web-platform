// Puts four seeded renders in a LOCAL database into the states the admin render list shows,
// with dates far enough away that they never run out, or long past for a purge that's due:
//
//     node database/dev/seed-render-states.mjs
//
//   sakura-sunset      deleted: purged on 9999-12-31, so it stays restorable
//   sakura-couch       purge due: its grace period ended on 2000-01-01, so it can't be restored.
//                      `wrangler dev` runs the hourly purge only when triggered by hand
//                      (/__scheduled); a purge removes the row, which the Python seed brings back
//   frozen-phoenix     scheduled: published on 9999-12-31, so the public catalog never lists it
//   nether-honeymoon   unpublished: its files wait in staging
//
// The renders come from `python3 database/dev/creation_renders_seed.py --apply`, so run that
// first. Rerunning puts all four back in these states, undoing a restore or publish made in
// the admin panel. A render purged since can only come back by rerunning the Python seed.
//
// Moving a render changes the folder its files are read from: `/<year>/renders/<slug>/` follows
// the publish year, and an unpublished render reads from `staging/renders/<id>/`. Neither
// exists on the CDN, so the script copies the CDN files into the R2 bucket `wrangler dev`
// simulates (services/api-worker/.wrangler/state), which the admin app's local asset route serves.
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { connectDatabase } from '../pg-client.mjs';

const LOCAL_URL = 'postgresql://sedaia:sedaia_dev@127.0.0.1:5432/sedaia';
const CDN = 'https://assets.sedaia-designs.org/creations';
const BUCKET = 'sedaia-web-platform-storage';
const WORKER_DIR = resolve(import.meta.dirname, '../../services/api-worker');
const FAR_FUTURE_DATE = '9999-12-31';
const FAR_FUTURE_TIME = '9999-12-31T23:59:59Z';
const PAST_TIME = '2000-01-01T00:00:00Z';
const VARIANTS = ['preview.webp', 'thumbnail.webp'];
const CONTENT_TYPES = {
    avif: 'image/avif',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
};

// `source` and `publishDate` are the render's CDN folder and real publish date, which its row
// no longer holds once moved.
const RENDERS = [
    {
        slug: 'sakura-sunset',
        state: 'deleted',
        source: '/2024/renders/sakura-sunset/',
        publishDate: '2024-10-01',
    },
    {
        slug: 'sakura-couch',
        state: 'purge-due',
        source: '/2023/renders/sakura-couch/',
        publishDate: '2023-09-01',
    },
    {
        slug: 'frozen-phoenix',
        state: 'scheduled',
        source: '/2025/renders/frozen-phoenix/',
        publishDate: '2025-05-01',
    },
    {
        slug: 'nether-honeymoon',
        state: 'unpublished',
        source: '/2025/renders/nether-honeymoon/',
        publishDate: '2025-10-01',
    },
];

const url = process.env.DATABASE_URL ?? LOCAL_URL;
const host = new URL(url).hostname;
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
    throw new Error(`Refusing to seed a non-local database (${host})`);
}

/** Sets the render's columns for its state and answers the R2 folder its files must be in. */
async function applyState(query, render) {
    // A deleted render keeps its published date and folder until the purge removes it
    const deleted = (deleteAfter) => ({
        text: `UPDATE creation_renders
               SET publish_date = $2::date, base_path = $3, delete_after = $4::timestamptz
               WHERE slug = $1`,
        values: [render.slug, render.publishDate, render.source, deleteAfter],
    });
    const updates = {
        deleted: deleted(FAR_FUTURE_TIME),
        'purge-due': deleted(PAST_TIME),
        scheduled: {
            text: `UPDATE creation_renders
                   SET publish_date = $2::date, base_path = $3, delete_after = NULL
                   WHERE slug = $1`,
            values: [
                render.slug,
                FAR_FUTURE_DATE,
                `/9999/renders/${render.slug}/`,
            ],
        },
        unpublished: {
            text: `UPDATE creation_renders
                   SET publish_date = NULL, base_path = NULL, delete_after = NULL
                   WHERE slug = $1`,
            values: [render.slug],
        },
    }[render.state];
    await query(updates.text, updates.values);

    const [row] = await query(
        'SELECT id, base_path, original_image FROM creation_renders WHERE slug = $1',
        [render.slug],
    );
    const folder =
        row.base_path === null
            ? `staging/renders/${row.id}/`
            : `creations${row.base_path}`;
    return { folder, originalImage: row.original_image };
}

/** Copies the render's image and variants from its CDN folder into the local bucket. */
async function copyFiles(render, folder, originalImage, scratch) {
    if (`creations${render.source}` === folder) return;
    for (const name of [originalImage, ...VARIANTS]) {
        const response = await fetch(`${CDN}${render.source}${name}`);
        if (!response.ok) {
            throw new Error(
                `CDN answered ${response.status} for ${render.source}${name}`,
            );
        }
        const file = join(scratch, name);
        await writeFile(file, Buffer.from(await response.arrayBuffer()));
        const extension = name.split('.').pop().toLowerCase();
        const result = spawnSync(
            'npx',
            [
                'wrangler',
                'r2',
                'object',
                'put',
                `${BUCKET}/${folder}${name}`,
                '--local',
                '--file',
                file,
                '--content-type',
                CONTENT_TYPES[extension],
            ],
            { cwd: WORKER_DIR, stdio: ['ignore', 'ignore', 'inherit'] },
        );
        if (result.status !== 0)
            throw new Error(`wrangler couldn't store ${folder}${name}`);
    }
}

const sql = await connectDatabase(url);
const scratch = await mkdtemp(join(tmpdir(), 'sedaia-render-states-'));
try {
    const found = await sql.query(
        'SELECT slug FROM creation_renders WHERE slug = ANY($1)',
        [RENDERS.map((render) => render.slug)],
    );
    const missing = RENDERS.filter(
        (render) => !found.some((row) => row.slug === render.slug),
    );
    if (missing.length > 0) {
        throw new Error(
            `Missing renders: ${missing.map((render) => render.slug).join(', ')}. ` +
                'Run python3 database/dev/creation_renders_seed.py --apply first.',
        );
    }

    for (const render of RENDERS) {
        const { folder, originalImage } = await sql.transaction(({ query }) =>
            applyState(query, render),
        );
        await copyFiles(render, folder, originalImage, scratch);
        console.log(`${render.slug}: ${render.state} (files in ${folder})`);
    }
} finally {
    await rm(scratch, { recursive: true, force: true });
    await sql.close();
}
