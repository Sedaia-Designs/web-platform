import type { JSX } from '@solidjs/web';

interface TextHeaderProps {
    title: string;
    children: JSX.Element;
    aside?: JSX.Element;
}

interface ImageProps {
    src: string;
    alt: string;
}

export function TextOnlyPreview(props: TextHeaderProps) {
    return (
        <>
            <h3 class="subroute-preview__header">{props.title}</h3>
            <div class="subroute-preview__content">{props.children}</div>
            {props.aside && (
                <div class="subroute-preview__aside">{props.aside}</div>
            )}
        </>
    );
}

export function TextHeaderImagePreview(
    props: TextHeaderProps & { image: ImageProps },
) {
    return (
        <>
            <h3 class="subroute-preview__header">{props.title}</h3>
            <div class="subroute-preview__content">{props.children}</div>
            <img
                class="subroute-preview__image"
                src={props.image.src}
                alt={props.image.alt}
            />
        </>
    );
}

export function ImageHeaderPreview(
    props: TextHeaderProps & { headerImage: ImageProps; image: ImageProps },
) {
    return (
        <>
            <h3 class="subroute-preview__header subroute-preview__header--image">
                <img src={props.headerImage.src} alt={props.title} />
            </h3>
            <div class="subroute-preview__content">{props.children}</div>
            <img
                class="subroute-preview__image"
                src={props.image.src}
                alt={props.image.alt}
            />
        </>
    );
}
