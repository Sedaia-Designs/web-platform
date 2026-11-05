<div class="showcase-item-loading" role="status" aria-label="Loading showcase item">
    <span class="bar heading" aria-hidden="true"></span>
    <span class="bar button" aria-hidden="true"></span>
    <span class="bar line" aria-hidden="true"></span>
    <span class="bar line short" aria-hidden="true"></span>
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

    .bar {
        display: block;
        border-radius: 1rem;
        background: linear-gradient(
            90deg,
            var(--color-surface-2) 25%,
            hsl(from var(--color-accent-1) h s l / 40%) 50%,
            var(--color-surface-2) 75%
        );
        background-size: 200% 100%;
        animation: shimmer 1.5s ease-in-out infinite;

        &.heading {
            width: 12rem;
            height: 1.25rem;
        }

        &.button {
            width: 100%;
            height: 2.75rem;
            margin-bottom: 1rem;
        }

        &.line {
            width: 90%;
            height: 0.75rem;

            &.short {
                width: 65%;
            }
        }
    }

    @keyframes shimmer {
        to {
            background-position-x: -200%;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .bar {
            animation: none;
        }
    }
</style>
