import { children as resolveChildren, Show } from 'solid-js';
import { JSX } from '@solidjs/web';
import { Anchor, IconBundle } from '@sedaia/ui';
import { resolveCdnPath } from '@sedaia/cdnHelpers';

interface HeaderProps {
    children?: JSX.Element;
    class?: string;
    title: JSX.Element | string;
    description?: JSX.Element | string;
    image?: string;
}

export default function StandardHeader({
    children,
    title = 'Sedaia Designs',
    description,
    image = resolveCdnPath('/images/headers/about-preview.avif'),
    class: className,
}: HeaderProps) {
    const resolvedChildren = resolveChildren(() => children);

    return (
        <header class={`header-standard ${className || ''}`}>
            <div
                class="header-standard__background"
                style={
                    image ? { 'background-image': `url(${image})` } : undefined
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
                    {title}
                </h1>
                <div class={'header-standard__children'}>
                    <Show when={description !== undefined}>{description}</Show>
                    <Show when={resolvedChildren.toArray().length > 0}>
                        {resolvedChildren()}
                    </Show>
                </div>

                <div
                    class={`header-standard__social-links${description !== undefined ? ' header__social-links--after-description' : ''}`}
                >
                    <Anchor
                        href={'https://youtube.com/c/SakuraSedaia'}
                        class={'button'}
                    >
                        <IconBundle name={'youtube'} /> <span>Youtube</span>
                    </Anchor>
                    <Anchor
                        href={'https://www.artstation.com/sedaia-designs'}
                        class={'button'}
                    >
                        <IconBundle name={'artstation'} />{' '}
                        <span>Artstation</span>
                    </Anchor>
                    <Anchor
                        href={'https://github.com/SakuraSedaia'}
                        class={'button'}
                    >
                        <IconBundle name={'github'} /> <span>Github</span>
                    </Anchor>
                </div>
            </div>
        </header>
    );
}
