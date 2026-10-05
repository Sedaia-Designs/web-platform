import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';

const without = (value, key) =>
    Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
const digest = (value) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');

function assertUnique(rows, keyOf, fileName) {
    const keys = new Set();
    for (const row of rows) {
        const key = JSON.stringify(keyOf(row));
        if (keys.has(key))
            throw new Error(`Duplicate catalog key in ${fileName}: ${key}`);
        keys.add(key);
    }
    return rows;
}

function releaseRows(document, kind) {
    const rows = [];
    const products = Object.entries(document).filter(
        ([key]) => key !== '$schema',
    );
    products.forEach(([productKey, product], productOrder) => {
        Object.entries(product.branches).forEach(
            ([branchKey, branch], branchOrder) => {
                branch.versions.forEach((version, versionOrder) => {
                    version.builds.forEach((build, buildOrder) => {
                        const filename =
                            kind === 'addon'
                                ? version.fileName
                                : build.fileName;
                        const row = {
                            productKey,
                            branchKey,
                            versionKey: version.version,
                            buildKey:
                                build.label ??
                                (version.builds.length === 1
                                    ? 'default'
                                    : String(buildOrder)),
                            productOrder,
                            branchOrder,
                            versionOrder,
                            buildOrder,
                            productData: without(product, 'branches'),
                            branchData: without(branch, 'versions'),
                            versionData: without(version, 'builds'),
                            buildData: build,
                            sourceArtifactPath:
                                branch.path && filename
                                    ? posix.join(branch.path, filename)
                                    : null,
                        };
                        row.sourceSha256 = digest(row);
                        rows.push(row);
                    });
                });
            },
        );
    });
    return assertUnique(
        rows,
        ({ productKey, branchKey, versionKey, buildKey }) => [
            productKey,
            branchKey,
            versionKey,
            buildKey,
        ],
        `${kind}-index.json`,
    );
}

export async function loadProjectCatalog(directory) {
    const read = async (name) =>
        JSON.parse(await readFile(join(directory, name), 'utf8'));
    const [addons, code, renders, sacr] = await Promise.all([
        read('addon-index.json'),
        read('code.json'),
        read('renders.json'),
        read('sacr-index.json'),
    ]);

    const cards = assertUnique(
        code.projects.map((card, displayOrder) => ({
            cardKey: card.linkPath,
            displayOrder,
            ...card,
            sourceSha256: digest(card),
        })),
        (card) => card.cardKey,
        'code.json',
    );

    const images = assertUnique(
        renders.images.map((entry, displayOrder) => {
            const [renderKey, render] = Object.entries(entry)[0] ?? [];
            if (!renderKey || Object.keys(entry).length !== 1) {
                throw new Error(
                    `Expected one keyed render in renders.json at index ${displayOrder}`,
                );
            }
            return {
                renderKey,
                displayOrder,
                ...render,
                sourceSha256: digest(render),
            };
        }),
        (image) => image.renderKey,
        'renders.json',
    );

    return {
        addons: releaseRows(addons, 'addon'),
        cards,
        images,
        sacr: releaseRows(sacr, 'sacr'),
    };
}
