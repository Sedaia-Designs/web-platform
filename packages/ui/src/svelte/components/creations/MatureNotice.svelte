<script lang="ts">
    // Notice laid over a mature render's blurred tile in a gallery. The tile blurs its own image
    // (`filter: blur(...)` while `render.mature`); RenderModal asks before showing the full image.
</script>

<span class="mature-notice">Mature content · select to view</span>

<style lang="scss">
    .mature-notice {
        position: absolute;
        inset: 0;
        display: grid;
        place-content: center;
        padding: 1rem;
        color: var(--color-text-0);
        font-family: var(--font-heading), sans-serif;
        font-weight: var(--font-weight-semibold);
        text-align: center;
        background: hsl(0 0% 0% / 40%);
        pointer-events: none;
    }
</style>
