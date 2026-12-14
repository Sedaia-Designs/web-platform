import { createSignal, onCleanup } from 'solid-js';

/**
 * Copies `text` to the clipboard and says "Copied" for a moment. A browser that refuses the copy
 * leaves the button as it was; the text stays selectable beside it.
 */
export default function CopyButton(props: { text: string; label: string }) {
    const [copied, setCopied] = createSignal(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    onCleanup(() => clearTimeout(timer));

    async function copy() {
        try {
            await navigator.clipboard.writeText(props.text);
        } catch {
            return;
        }
        setCopied(true);
        clearTimeout(timer);
        timer = setTimeout(() => setCopied(false), 2000);
    }

    return (
        <button
            type={'button'}
            class={'button copy-button'}
            aria-label={props.label}
            onClick={() => void copy()}
        >
            {copied() ? 'Copied' : 'Copy'}
        </button>
    );
}
