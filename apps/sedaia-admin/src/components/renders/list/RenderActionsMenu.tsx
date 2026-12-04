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
    // and masks), closes on Escape or a click outside, and hands focus back to its button
    // when it closes. CSS anchors it to its button.
    const menuId = `render-actions-${createUniqueId()}`;
    const anchorName = `--${menuId}`;
    // eslint-disable-next-line no-unassigned-vars
    let menu: HTMLDivElement | undefined;

    const items = () =>
        Array.from(
            menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ??
                [],
        );

    function focusItem(index: number) {
        const all = items();
        if (all.length === 0) return;
        all[(index + all.length) % all.length].focus();
    }

    function onToggle(event: ToggleEvent) {
        if (event.newState === 'open') focusItem(0);
    }

    // The menu button pattern: arrows move through the items and wrap, Home and End jump to
    // the ends, and Tab closes the menu so focus moves on from its button
    function onKeyDown(event: KeyboardEvent) {
        const current = items().indexOf(
            document.activeElement as HTMLButtonElement,
        );
        switch (event.key) {
            case 'ArrowDown':
                focusItem(current + 1);
                break;
            case 'ArrowUp':
                focusItem(current - 1);
                break;
            case 'Home':
                focusItem(0);
                break;
            case 'End':
                focusItem(-1);
                break;
            case 'Tab':
                menu?.hidePopover();
                return;
            default:
                return;
        }
        event.preventDefault();
    }

    return (
        <>
            <button
                type={'button'}
                popovertarget={menuId}
                aria-haspopup={'menu'}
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
                aria-label={`Options for ${props.displayName}`}
                class={'render-actions-menu'}
                // eslint-disable-next-line solid/style-prop -- position-anchor is valid CSS (anchor positioning); the rule's property list predates it
                style={{ 'position-anchor': anchorName }}
                onToggle={onToggle}
                onKeyDown={onKeyDown}
            >
                <For each={props.options}>
                    {(option) => (
                        <button
                            type={'button'}
                            role={'menuitem'}
                            tabindex={-1}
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
