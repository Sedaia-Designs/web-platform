import { createMemo, createSignal, Errored, For, Loading } from 'solid-js';
import { Anchor, Button, ImageModal } from '@sedaia/ui';
import ShowcaseItem from '~/components/sections/index/showcase-item';
import ShowcaseItemLoading from '~/components/sections/index/loading/showcase-item-loading';
import { getLatestRenders } from '../../../../util/render-api';
import { resolveCdnPath } from '@sedaia/cdnHelpers';
import type { RenderCatalogEntry } from '../../../../util/render-api';

export default function RenderShowcase() {
    const [selectedRender, setSelectedRender] =
        createSignal<RenderCatalogEntry | null>(null);
    const renders = createMemo(async () => {
        if (typeof window === 'undefined') return undefined;
        return getLatestRenders(3);
    });

    return (
        <section id="indexRenderShowcase" class="showcase-contain">
            <h2>Render Examples</h2>
            <p>These are some of my Render Projects that I've made</p>
            <div class="showcase">
                <Errored
                    fallback={<p role="alert">Renders could not be loaded.</p>}
                >
                    <Loading
                        fallback={
                            <>
                                <ShowcaseItemLoading />
                                <ShowcaseItemLoading />
                                <ShowcaseItemLoading />
                            </>
                        }
                    >
                        <For each={renders() ?? []}>
                            {(render) => (
                                <ShowcaseItem
                                    title={render.displayName}
                                    description={render.description}
                                    imagePath={`/creations${resolveCdnPath(render.basePath)}thumbnail.webp`}
                                    action={() => setSelectedRender(render)}
                                    actionLabel="View Full Image"
                                />
                            )}
                        </For>
                    </Loading>
                </Errored>
            </div>
            <ImageModal
                show={selectedRender() !== null}
                onClose={() => setSelectedRender(null)}
                src={
                    selectedRender()
                        ? `/creations${resolveCdnPath(selectedRender()!.basePath)}preview.webp`
                        : undefined
                }
                alt={selectedRender()?.displayName}
                title={selectedRender()?.displayName}
                description={
                    <>
                        <p>{selectedRender()?.description}</p>
                        <Anchor
                            href={`/creations${resolveCdnPath(selectedRender()!.imagePath)}`}
                            emboss={true}
                        >
                            Download {selectedRender()!.displayName}
                        </Anchor>
                    </>
                }
            />
        </section>
    );
}
