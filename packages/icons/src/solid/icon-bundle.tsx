import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { getIconMarkup, iconViewBox, type IconName } from '../registry.js';

export interface IconBundleProps extends JSX.SvgSVGAttributes<SVGSVGElement> {
    name: IconName;
    class?: string;
    /** Accessible name; omit for decorative icons, which are hidden from assistive technology. */
    label?: string;
}

// Same markup as the original packages/ui IconBundle (a `div.icon` around the SVG), so existing
// app styles for `.icon` keep working when they switch to this package.
export function IconBundle(props: IconBundleProps) {
    const others = omit(props, 'name', 'class', 'label');
    const markup = () => getIconMarkup(props.name);

    return (
        <Show when={markup()}>
            <div class={'icon'}>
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
            </div>
        </Show>
    );
}
