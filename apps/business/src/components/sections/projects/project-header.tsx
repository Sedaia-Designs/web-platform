import { children as resolveChildren, merge, Show } from 'solid-js';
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

export default function ProjectHeader(props: HeaderProps) {
    const merged = merge({ title: DEFAULT_NAME, image: DEFAULT_IMAGE }, props);
    const resolvedChildren = resolveChildren(() => merged.children);

    return (
        <header
            class={`header-projects ${merged.class || ''}`}
            style={
                merged.image
                    ? { 'background-image': `url(${merged.image})` }
                    : undefined
            }
        >
            <div class="header-projects__viewport">
                <div class={'header-projects__content'}>
                    <h1
                        class={
                            resolvedChildren.toArray().length
                                ? ''
                                : 'header__title--without-children'
                        }
                    >
                        {merged.title}
                    </h1>
                    <div class={'header-projects__children'}>
                        <Show when={merged.description !== undefined}>
                            {merged.description}
                        </Show>
                        <Show when={resolvedChildren.toArray().length > 0}>
                            {resolvedChildren()}
                        </Show>
                        <img
                            src={merged.image}
                            alt={`${merged.title}`}
                            width={'800px'}
                        />
                    </div>
                </div>
            </div>
        </header>
    );
}
