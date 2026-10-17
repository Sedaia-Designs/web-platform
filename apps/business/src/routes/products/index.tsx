import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Title } from '@solidjs/meta';
import { createEffect, createSignal, For, Show } from 'solid-js';
import StandardHeader from '~/components/sections/shared/standard-header';
import { getSacrCatalog } from '../../../util/sakura-character-rig-api';
import { getBlenderDevelopmentCatalog } from '../../../util/blender-development-api';

type ProductUpdate = {
    project: string;
    version: string;
    date: string;
    href: string;
    branch: string;
};

const products = [
    {
        title: 'Blender Development',
        category: 'Developer tool',
        description: 'Build, run, and debug Blender extensions from PyCharm.',
        image: resolveCdnPath(
            '/images/headers/blend-dev-prototype-screenshot-preview.avif',
        ),
        href: '/products/blender-development',
    },
    {
        title: "Sakura's Character Rig",
        category: 'Blender asset',
        description:
            'A lightweight, customizable Minecraft character rig for Blender.',
        image: resolveCdnPath('/images/headers/sr-gui-preview.avif'),
        href: '/products/sakura-character-rig',
    },
];

function normalizedDate(date: string): number {
    const parsed = Date.parse(date);
    return Number.isNaN(parsed) ? 0 : parsed;
}

export default function Products() {
    const [updates, setUpdates] = createSignal<ProductUpdate[]>([]);
    const [loading, setLoading] = createSignal(true);
    const [failed, setFailed] = createSignal(false);

    createEffect(
        () => true,
        () => {
            if (typeof window === 'undefined') return;
            void (async () => {
                const [rig, plugin] = await Promise.allSettled([
                    getSacrCatalog(),
                    getBlenderDevelopmentCatalog(),
                ]);
                const entries: ProductUpdate[] = [];

                if (rig.status === 'fulfilled') {
                    for (const [branch, catalog] of Object.entries(
                        rig.value.branches,
                    )) {
                        for (const release of catalog.versions) {
                            if (release.date)
                                entries.push({
                                    project: "Sakura's Character Rig",
                                    version: release.version,
                                    date: release.date,
                                    href: `/products/sakura-character-rig?branch=${encodeURIComponent(branch)}&version=${encodeURIComponent(release.version)}#downloads`,
                                    branch,
                                });
                        }
                    }
                }
                if (plugin.status === 'fulfilled') {
                    for (const [branch, majors] of Object.entries(
                        plugin.value.branches,
                    )) {
                        for (const artifacts of Object.values(majors ?? {})) {
                            for (const artifact of artifacts) {
                                if (artifact.date)
                                    entries.push({
                                        project: 'Blender Development',
                                        version: artifact.version,
                                        date: artifact.date,
                                        href: `/products/blender-development?branch=${encodeURIComponent(branch)}&version=${encodeURIComponent(artifact.version)}#downloads`,
                                        branch,
                                    });
                            }
                        }
                    }
                }

                setUpdates(
                    entries
                        .sort(
                            (a, b) =>
                                normalizedDate(b.date) - normalizedDate(a.date),
                        )
                        .slice(0, 5),
                );
                setFailed(
                    rig.status === 'rejected' && plugin.status === 'rejected',
                );
                setLoading(false);
            })();
        },
    );

    return (
        <main class="products-page">
            <Title>Products - Sedaia Designs</Title>
            <StandardHeader
                title="Products"
                description={
                    <p>Tools and assets for Blender creators and developers.</p>
                }
                image={resolveCdnPath(
                    '/creations/2025/renders/birthday-overlook/preview.webp',
                )}
                class="index__header"
            />
            <section
                class="products-page__section"
                aria-labelledby="products-heading"
            >
                <div class="products-page__heading">
                    <h2 id="products-heading">Explore products</h2>
                    <p>Find project details, documentation, and downloads.</p>
                </div>
                <div class="products-page__grid">
                    <For each={products}>
                        {(product) => (
                            <a class="products-page__card" href={product.href}>
                                <img
                                    src={product.image}
                                    alt=""
                                    loading="lazy"
                                />
                                <div class="products-page__card-content">
                                    <span class="products-page__eyebrow">
                                        {product.category}
                                    </span>
                                    <h3>{product.title}</h3>
                                    <p>{product.description}</p>
                                    <span class="products-page__card-link">
                                        Explore product →
                                    </span>
                                </div>
                            </a>
                        )}
                    </For>
                </div>
            </section>
            <section
                class="products-page__section"
                aria-labelledby="updates-heading"
            >
                <div class="products-page__heading">
                    <h2 id="updates-heading">Latest updates</h2>
                    <p>Recent releases from the project catalogs.</p>
                </div>
                <Show when={!loading()} fallback={<p>Loading updates…</p>}>
                    <Show
                        when={updates().length > 0}
                        fallback={
                            <p>
                                {failed()
                                    ? 'Updates are unavailable right now. Visit a product page to check its releases.'
                                    : 'No dated updates are available yet.'}
                            </p>
                        }
                    >
                        <ul class="products-page__updates">
                            <For each={updates()}>
                                {(update) => (
                                    <li>
                                        <a href={update.href}>
                                            <span>
                                                <strong>
                                                    {update.project}
                                                </strong>
                                                <span class="products-page__update-detail">
                                                    {update.branch} ·{' '}
                                                    {update.version}
                                                </span>
                                            </span>
                                            <time
                                                datetime={new Date(
                                                    normalizedDate(update.date),
                                                )
                                                    .toISOString()
                                                    .slice(0, 10)}
                                            >
                                                {update.date}
                                            </time>
                                        </a>
                                    </li>
                                )}
                            </For>
                        </ul>
                    </Show>
                </Show>
            </section>
        </main>
    );
}
