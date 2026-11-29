import { Show, untrack } from 'solid-js';
import { useLinkState } from '@solidjs/router';
import { IconBundle, type IconName } from '@sedaia/icons/solid';
import { Anchor } from '@sedaia/ui/solid';
import type { NavRoute } from '~/types';

/** Keeps every row's label in line, whether or not it has an icon. */
export function ItemIcon(props: { name?: IconName }) {
    return (
        <span class={'nav-icon'}>
            <Show when={props.name}>
                {(name) => <IconBundle name={name()} />}
            </Show>
        </span>
    );
}

export default function NavLink(props: {
    route: NavRoute;
    icon?: IconName;
    showIcon?: boolean;
    /** Mark the link active only on its own page, not on the pages under it. */
    end?: boolean;
}) {
    // Options are read once, when the link is made
    const link = useLinkState(() => props.route.path, {
        end: untrack(() => props.end),
    });

    return (
        <Anchor
            href={props.route.path}
            class={'nav-row'}
            data-active={link.active() || undefined}
            aria-current={link.current() ? 'page' : undefined}
        >
            <Show when={props.showIcon}>
                <ItemIcon name={props.icon} />
            </Show>
            <span class={'nav-label'}>{props.route.name}</span>
        </Anchor>
    );
}
