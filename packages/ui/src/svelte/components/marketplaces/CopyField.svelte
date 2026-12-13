<script lang="ts">
    // A read-only value with a Copy button, for text the visitor pastes elsewhere.
    type Props = {
        /** Names the field, and the button for assistive technology. */
        label: string;
        value: string;
    };

    let { label, value }: Props = $props();

    let status = $state<'idle' | 'copied' | 'failed'>('idle');
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function copy() {
        clearTimeout(timer);
        try {
            await navigator.clipboard.writeText(value);
            status = 'copied';
        } catch {
            status = 'failed';
        }
        timer = setTimeout(() => (status = 'idle'), 2500);
    }

    const statusText = {
        idle: '',
        copied: 'Copied',
        failed: "Couldn't copy; select the address instead",
    } as const;

    $effect(() => () => clearTimeout(timer));
</script>

<div class="copy-field">
    <label>
        <span class="label">{label}</span>
        <input
            type="text"
            readonly
            {value}
            onfocus={(e) => e.currentTarget.select()}
        />
    </label>
    <button type="button" class="button" onclick={copy}>Copy</button>
    <span class="status" role="status">
        {statusText[status]}
    </span>
</div>

<style lang="scss">
    .copy-field {
        display: flex;
        flex-wrap: wrap;
        align-items: end;
        gap: 0.5rem;
    }

    label {
        display: flex;
        flex: 1 1 18rem;
        flex-direction: column;
        gap: 0.25rem;
    }

    .label {
        font-size: var(--text-sm);
    }

    input {
        font: inherit;
        padding: 0.4rem 0.6rem;
    }

    .status {
        flex-basis: 100%;
        min-height: 1lh;
        font-size: var(--text-sm);
    }
</style>
