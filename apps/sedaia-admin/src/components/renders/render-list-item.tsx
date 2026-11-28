import { useNavigate } from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { IconBundle } from '@sedaia/icons/solid';
import { createUniqueId, For, Show } from 'solid-js';

interface RenderListItemProps {
    data: RenderResponse;
    addTag: (tag: string) => void;
}

export default function RenderListItem(props: RenderListItemProps) {
    const data = props.data;
    const navigate = useNavigate();

    // The menu is a native popover: it opens in the top layer (clear of the row's overflow
    // and masks), and closes on Escape or a click outside. CSS anchors it to its button.
    const menuId = `render-actions-${createUniqueId()}`;
    const anchorName = `--${menuId}`;
    // eslint-disable-next-line no-unassigned-vars
    let menu: HTMLDivElement | undefined;

    const options = [
        {
            label: 'Edit',
            action: () =>
                navigate(
                    `/dashboard/renders/edit/${encodeURIComponent(data.id)}`,
                ),
        },
        { label: 'Delete', action: () => {}, danger: true },
    ];

    return (
        <div class={'render-list-item'}>
            <div class={'image-container'}>
                {/* Unpublished renders have no base path: their files are still in staging */}
                <Show when={data.basePath}>
                    {(basePath) => (
                        <img
                            src={`/creations${basePath()}thumbnail.webp`}
                            alt={data.imageAlt ?? data.displayName}
                        />
                    )}
                </Show>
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
            <div class={'published-date'}>
                <Show
                    when={data.publishDate}
                    fallback={<span class={'unpublished'}>Unpublished</span>}
                >
                    {(date) => date()}
                </Show>
            </div>
            <div class={'updated-date'}>{localDate(data.updatedAt)}</div>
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

/**
 * An ISO timestamp as its local calendar date, in the same YYYY-MM-DD form as a publish date.
 *
 * @param iso The timestamp, such as a render's `updatedAt`.
 */
function localDate(iso: string): string {
    // The en-CA locale formats dates as YYYY-MM-DD
    return new Date(iso).toLocaleDateString('en-CA');
}
