import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { getIconMarkup, iconViewBox, type IconName } from '../registry.js';

export interface IconBundleProps extends JSX.SvgSVGAttributes<SVGSVGElement> {
    name: IconName;
    class?: string;
    /** Accessible name; omit for decorative icons, which are hidden from assistive technology. */
    label?: string;
}

// A `span.icon` around the SVG, matching the Svelte component; a span keeps it valid inside
// phrasing-only parents such as <button> and <a>.
export function IconBundle(props: IconBundleProps) {
    const others = omit(props, 'name', 'class', 'label');
    const markup = () => getIconMarkup(props.name);

    return (
        <Show when={markup()}>
            <span class={'icon'}>
                <svg
                    viewBox={iconViewBox}
                    fill="currentColor"
                    role={props.label ? 'img' : undefined}
                    aria-label={props.label}
                    aria-hidden={props.label ? undefined : 'true'}
                    class={props.class}
                    {...others}
                    innerHTML={markup()}
                />
            </span>
        </Show>
    );
}
