import { createMemo } from 'solid-js';
import type { JSX } from '@solidjs/web';

interface LinkProps {
    path: string;
    class?: string;
    children?: JSX.Element;
    disabled?: boolean;
}

export default function DownloadLink(props: LinkProps) {
    const downloadPath = createMemo(() => `/downloads/${props.path}`);

    const fileName = createMemo(() => {
        if (!props.path) return undefined;
        const parts = props.path.split('/');
        return parts[parts.length - 1];
    });

    return (
        <a
            href={props.disabled || !props.path ? undefined : downloadPath()}
            download={props.disabled ? undefined : fileName()}
            class={`${props.class || ''} ${props.disabled ? 'disabled' : ''}`}
            onClick={(e) => {
                if (props.disabled || !props.path) e.preventDefault();
            }}
        >
            {props.children || 'Download'}
        </a>
    );
}
