<script lang="ts" module>
    // SVG icons from src/lib/assets/icons/, ported from packages/ui/src/assets/vectors/.
    // They use `fill="currentColor"`, so they take the surrounding text color.
    const icons = import.meta.glob<string>('../../assets/icons/*.svg', {
        eager: true,
        query: '?raw',
        import: 'default',
    });

    const byName = Object.fromEntries(
        Object.entries(icons).map(([path, svg]) => [path.split('/').pop()!.replace(/\.svg$/, ''), svg]),
    );

    export type IconName = 'envelope' | 'discord' | 'telegram';
</script>

<script lang="ts">
    let { name, label }: { name: IconName; /** Accessible name; omit for decorative icons */ label?: string } =
        $props();
</script>

<span class="icon" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}>
    <!-- Trusted, local SVG files bundled at build time -->
    {@html byName[name]}
</span>

<style>
    .icon {
        display: inline-flex;
        width: 1.25em;
        height: 1.25em;
        flex-shrink: 0;
    }

    .icon :global(svg) {
        width: 100%;
        height: 100%;
    }
</style>
