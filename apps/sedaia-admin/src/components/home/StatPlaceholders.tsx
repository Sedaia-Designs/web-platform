import { For } from 'solid-js';

const STATS = ['Downloads', 'Site visits', 'Storage used'];

/** Stands in for the home page's statistics until the API provides any. */
export default function StatPlaceholders() {
    return (
        <dl class={'stat-placeholders'}>
            <For each={STATS}>
                {(name) => (
                    <div>
                        <dt>{name}</dt>
                        <dd>Coming soon</dd>
                    </div>
                )}
            </For>
        </dl>
    );
}
