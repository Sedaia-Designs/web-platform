import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Anchor } from '@sedaia/ui';
import { Switch, Match, Show } from 'solid-js';
import { JSX } from '@solidjs/web';

interface ShowcaseItemProps {
    title: string;
    description: string | JSX.Element;
    imagePath: string;
    action?: string | (() => void) | null;
    actionLabel?: string;
}

export default function ShowcaseItem(props: ShowcaseItemProps) {
    return (
        <div
            class={'showcase__item'}
            style={{
                'background-image': `url(${resolveCdnPath(props.imagePath)})`,
            }}
        >
            <div class={'showcase__item__content'}>
                <div class={'showcase__item__content__heading'}>
                    <h3>{props.title}</h3>
                    <Switch>
                        <Match when={typeof props.action === 'string'}>
                            <Anchor href={props.action as string} emboss={true}>
                                {props.actionLabel ?? 'View Project'}
                            </Anchor>
                        </Match>
                        <Match when={typeof props.action === 'function'}>
                            <button
                                type="button"
                                class="button"
                                onClick={() => (props.action as () => void)()}
                            >
                                {props.actionLabel ?? 'View Image'}
                            </button>
                        </Match>
                    </Switch>
                </div>
                <div class={'showcase__item__content__description'}>
                    <Show
                        when={typeof props.description == 'string'}
                        fallback={props.description}
                    >
                        <p>{props.description}</p>
                    </Show>
                </div>
            </div>
        </div>
    );
}
