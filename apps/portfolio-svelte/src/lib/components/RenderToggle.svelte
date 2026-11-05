<script lang="ts">
    // Fixed switch that hides the portfolio content to show the render collage behind it.
    // Ported from apps/portfolio/src/components/collage-button.tsx; the switch styling is adapted
    // from https://codepen.io/mallendeo/pen/QWKrEL.
    let { checked = $bindable(false) }: { checked?: boolean } = $props();
</script>

<label class="render-toggle">
    <span>Show renders</span>
    <input class="visually-hidden" type="checkbox" role="switch" bind:checked />
    <span class="track" aria-hidden="true"></span>
</label>

<style lang="scss">
    .render-toggle {
        position: fixed;
        z-index: 3;
        // Below the portfolio's sticky navbar
        top: calc(var(--nav-ribbon-height) + 1rem);
        right: 1rem;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        padding: 0.75rem 1rem;
        border: 1px solid var(--portfolio-line);
        border-radius: 0.75rem;
        color: var(--portfolio-line);
        font-weight: var(--font-weight-semibold);
        background-color: var(--portfolio-surface-2);
        box-shadow: var(--shadow-md);
        cursor: pointer;
        user-select: none;
    }

    .track {
        display: block;
        width: 3.5rem;
        height: 1.75rem;
        padding: 2px;
        border: 2px solid var(--portfolio-line);
        border-radius: 2em;
        background-color: var(--portfolio-surface-1);
        transition-property: border-color;

        // The knob
        &::after {
            content: '';
            position: relative;
            left: 0;
            display: block;
            width: 50%;
            height: 100%;
            border-radius: 1em;
            background-color: var(--portfolio-line);
            transition-property: left, background-color;
        }
    }

    input:checked + .track {
        border-color: var(--portfolio-accent);

        &::after {
            left: 50%;
            background-color: var(--portfolio-accent);
        }
    }

    input:focus-visible + .track {
        outline: 3px solid var(--portfolio-accent);
        outline-offset: 4px;
    }
</style>
