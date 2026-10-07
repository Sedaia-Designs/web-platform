import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import { CDN_BASE_URL, resolveCdnPath } from '../util/resolve-cdn-path.js';

export interface CdnImageProps extends Omit<
    JSX.ImgHTMLAttributes<HTMLImageElement>,
    'src'
> {
    src?: string;
}

/**
 * Represents an image served from a Content Delivery Network (CDN).
 * This function serves as a constructor or factory for creating instances
 * of a CDN-based image representation. It is commonly used for optimizing
 * image loading and delivery in web applications.
 *
 * @param props
 */
export default function CdnImage(props: CdnImageProps) {
    const imageProps = omit(props, 'src', 'alt');
    const resolvedSrc = () => resolveCdnPath(props.src);

    return (
        <img
            src={`${CDN_BASE_URL}${resolvedSrc()}`}
            {...imageProps}
            alt={props.alt ?? resolvedSrc()}
        />
    );
}
