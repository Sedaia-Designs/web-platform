import { IconBundle } from '@sedaia/icons/solid';
import { createUniqueId, For } from 'solid-js';

/** One entry in a render's options menu. */
export interface MenuOption {
    label: string;
    action: () => void;
    danger?: boolean;
}

/** A render row's options button and the menu it opens. */
export default function RenderActionsMenu(props: {
    displayName: string;
    options: MenuOption[];
}) {
    // The menu is a native popover: it opens in the top layer (clear of the row's overflow
    // and masks), and closes on Escape or a click outside. CSS anchors it to its button.
    const menuId = `render-actions-${createUniqueId()}`;
    const anchorName = `--${menuId}`;
    // eslint-disable-next-line no-unassigned-vars
    let menu: HTMLDivElement | undefined;

    return (
        <>
            <button
                type={'button'}
                popovertarget={menuId}
                aria-label={`Options for ${props.displayName}`}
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
                <For each={props.options}>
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
        </>
    );
}
