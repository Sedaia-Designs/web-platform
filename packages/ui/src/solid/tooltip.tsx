// Shows `text` above its children on hover or keyboard focus. The look lives in
// ../styles/_tooltip.scss, which the app must load.
import type { JSX } from '@solidjs/web';

export type TooltipProps = {
    children: JSX.Element;
    text: string;
};

export function Tooltip(props: TooltipProps) {
    return (
        <div class={'tooltip-container'} tabindex={0}>
            <span class={'tooltip'}>{props.text}</span>
            {props.children}
        </div>
    );
}
