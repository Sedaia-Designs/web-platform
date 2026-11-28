import { RenderCatalogEntry } from '@sedaia/ui';
import { For } from 'solid-js';

interface RenderListItemProps {
    data: RenderCatalogEntry;
}

export default function RenderListItem(props: RenderListItemProps) {
    const data = props.data;

    return (
        <div class={'render-list-item'}>
            <img
                src={`https://assets.sedaia-designs.org${data.basePath}thumbnail.webp`}
                alt={data.displayName}
            />
            <div class={'title'}>{data.displayName}</div>
            <div class={'tags'}>
                <For each={data.tags}>
                    {(tag: string) => <span class={'tag-pill'}>{tag}</span>}
                </For>
            </div>
            <div class={'actions'}>{/* TODO: Put Render Actions here */}</div>
        </div>
    );
}
