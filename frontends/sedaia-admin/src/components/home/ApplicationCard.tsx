import { Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import type { NavRoute } from '~/types';

/** One of the panel's tools. The whole card links to it. */
export default function ApplicationCard(props: { route: NavRoute }) {
    return (
        <a class={'application-card'} href={props.route.path}>
            <Show when={props.route.icon}>
                {(icon) => <IconBundle name={icon()} />}
            </Show>
            <h3>{props.route.name}</h3>
            <Show when={props.route.description}>
                {(description) => <p>{description()}</p>}
            </Show>
        </a>
    );
}
