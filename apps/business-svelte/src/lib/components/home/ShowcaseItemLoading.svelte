<div
    class="showcase-item-loading"
    role="status"
    aria-label="Loading showcase item"
>
    <span class="skeleton heading" aria-hidden="true"></span>
    <span class="skeleton action" aria-hidden="true"></span>
    <span class="skeleton line" aria-hidden="true"></span>
    <span class="skeleton line short" aria-hidden="true"></span>
</div>

<style lang="scss">
    .showcase-item-loading {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        min-height: 25rem;
        padding: 1rem;
        border-radius: var(--radius-2xl);
        background-color: var(--color-surface-1);
    }

    // Bar sizes; the shimmer and reduced-motion handling come from .skeleton in app.scss
    .heading {
        width: 12rem;
        height: 1.25rem;
    }

    .action {
        width: 100%;
        height: 2.75rem;
        margin-bottom: 1rem;
    }

    .line {
        width: 90%;
        height: 0.75rem;

        &.short {
            width: 65%;
        }
    }
</style>
