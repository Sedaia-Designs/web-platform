import { children as resolveChildren, For, merge, Show } from 'solid-js';
import { JSX } from '@solidjs/web';
import { IconBundle } from '@sedaia/icons/solid';
import { Anchor } from '@sedaia/ui';
import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { socialLinks } from './social-links';

interface HeaderProps {
    children?: JSX.Element;
    class?: string;
    title: JSX.Element | string;
    description?: JSX.Element | string;
    image?: string;
}

export default function StandardHeader(props: HeaderProps) {
    const merged = merge(
        {
            title: 'Sedaia Designs',
            image: resolveCdnPath('/images/headers/about-preview.avif'),
        },
        props,
    );
    const resolvedChildren = resolveChildren(() => merged.children);

    return (
        <header class={`header-standard ${merged.class || ''}`}>
            <div
                class="header-standard__background"
                style={
                    merged.image
                        ? { 'background-image': `url(${merged.image})` }
                        : undefined
                }
            />

            <div class={'header-standard__content'}>
                <h1
                    class={
                        resolvedChildren.toArray().length
                            ? ''
                            : 'header__title--without-children'
                    }
                >
                    {merged.title}
                </h1>
                <div class={'header-standard__children'}>
                    <Show when={merged.description !== undefined}>
                        {merged.description}
                    </Show>
                    <Show when={resolvedChildren.toArray().length > 0}>
                        {resolvedChildren()}
                    </Show>
                </div>

                <div
                    class={`header-standard__social-links${merged.description !== undefined ? ' header__social-links--after-description' : ''}`}
                >
                    <For each={socialLinks}>
                        {(social) => (
                            <Anchor href={social.href} emboss={true}>
                                <IconBundle name={social.icon} />{' '}
                                <span>{social.label}</span>
                            </Anchor>
                        )}
                    </For>
                </div>
            </div>
        </header>
    );
}
