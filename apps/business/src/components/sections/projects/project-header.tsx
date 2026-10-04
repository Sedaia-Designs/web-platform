import { children as resolveChildren, Show } from 'solid-js';
import { JSX } from '@solidjs/web';

const DEFAULT_NAME = 'Sedaia Designs';
const DEFAULT_IMAGE = '/images/headers/about.avif';

interface HeaderProps {
    children?: JSX.Element;
    class?: string;
    title: JSX.Element | string;
    description?: JSX.Element | string;
    image?: string;
}

export default function ProjectHeader({
    children,
    title = DEFAULT_NAME,
    description,
    image = DEFAULT_IMAGE,
    class: className,
}: HeaderProps) {
    const resolvedChildren = resolveChildren(() => children);

    return (
        <header class={`header-projects ${className || ''}`}>
            <div
                class="header-projects__viewport"
                style={
                    image ? { 'background-image': `url(${image})` } : undefined
                }
            >
                <div class={'header-projects__content'}>
                    <h1
                        class={
                            resolvedChildren.toArray().length
                                ? ''
                                : 'header__title--without-children'
                        }
                    >
                        {title}
                    </h1>
                    <div class={'header-projects__children'}>
                        <Show when={description !== undefined}>
                            {description}
                        </Show>
                        <Show when={resolvedChildren.toArray().length > 0}>
                            {resolvedChildren()}
                        </Show>
                        <img src={image} alt={`${title}`} width={'800px'} />
                    </div>
                </div>
            </div>
        </header>
    );
}
