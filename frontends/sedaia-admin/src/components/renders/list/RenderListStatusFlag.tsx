import { Show } from 'solid-js';
import { Tooltip } from '@sedaia/ui/solid';
import { IconBundle } from '@sedaia/icons/solid';
import { IconName } from '@sedaia/icons';

const actionRegistry = {
    delete: 'trash',
    'publish-scheduled': 'stopwatch',
} as const satisfies Record<string, IconName>;

export type StatusFlags = keyof typeof actionRegistry;

type RenderListStatusFlagProps<T> = {
    flag: StatusFlags;
    when: T | undefined | null | false;
    tooltip?: (value: NonNullable<T>) => string;
    class?: string;
};

export default function RenderListStatusFlag<T>(
    props: RenderListStatusFlagProps<T>,
) {
    const entry = (): IconName => actionRegistry[props.flag];
    const icon = () => <IconBundle name={entry()} class={props.class} />;

    return (
        <Show when={props.when}>
            {(key) => (
                <Show when={props.tooltip} fallback={icon()}>
                    {(tooltip) => (
                        <Tooltip text={tooltip()(key())}>{icon()}</Tooltip>
                    )}
                </Show>
            )}
        </Show>
    );
}
