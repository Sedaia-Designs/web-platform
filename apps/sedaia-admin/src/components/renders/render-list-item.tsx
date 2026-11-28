import { RenderCatalogEntry } from '@sedaia/ui';
import { IconBundle } from '@sedaia/icons/solid';
import { createUniqueId, For } from 'solid-js';

interface RenderListItemProps {
    data: RenderCatalogEntry;
    addTag: (tag: string) => void;
}

export default function RenderListItem(props: RenderListItemProps) {
    const data = props.data;

    // The menu is a native popover: it opens in the top layer (clear of the row's overflow
    // and masks), and closes on Escape or a click outside. CSS anchors it to its button.
    const menuId = `render-actions-${createUniqueId()}`;
    const anchorName = `--${menuId}`;
    // eslint-disable-next-line no-unassigned-vars
    let menu: HTMLDivElement | undefined;

    const options = [
        { label: 'Edit', action: () => {} },
        { label: 'Delete', action: () => {}, danger: true },
    ];

    return (
        <div class={'render-list-item'}>
            <div class={'image-container'}>
                <img
                    src={`/creations${data.basePath}thumbnail.webp`}
                    alt={data.displayName}
                />
            </div>
            <div class={'title'}>{data.displayName}</div>
            <div class={'tags'}>
                <For each={data.tags}>
                    {(tag: string) => (
                        <button
                            class={'tag-pill'}
                            type={'button'}
                            onClick={() => props.addTag(tag)}
                        >
                            {tag}
                        </button>
                    )}
                </For>
            </div>

            <div class={'actions'}>
                <button
                    type={'button'}
                    popovertarget={menuId}
                    aria-label={`Options for ${data.displayName}`}
                    title={'Options'}
                    style={{ 'anchor-name': anchorName }}
                >
                    <IconBundle name={'dots-vertical'} />
                </button>
                <div
                    ref={menu}
                    id={menuId}
                    popover
                    role={'menu'}
                    class={'render-actions-menu'}
                    style={{ 'position-anchor': anchorName }}
                >
                    <For each={options}>
                        {(option) => (
                            <button
                                type={'button'}
                                role={'menuitem'}
                                class={{ danger: !!option.danger }}
                                onClick={() => {
                                    menu?.hidePopover();
                                    option.action();
                                }}
                            >
                                {option.label}
                            </button>
                        )}
                    </For>
                </div>
            </div>
        </div>
    );
}
