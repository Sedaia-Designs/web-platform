<script lang="ts">
    // Stand-in for a page that is not built yet: the page header, then an under-construction
    // notice with the planned publishing date when one is known.
    import PageHeader from './PageHeader.svelte';
    import { cdnUrl } from '#lib/cdn.ts';

    let {
        title,
        description,
        image = '/creations/2025/renders/birthday-overlook/preview.webp',
        releaseDate,
    }: {
        title: string;
        description: string;
        /** Root-relative CDN path of the header background */
        image?: string;
        /** Planned publishing date as `YYYY-MM-DD` */
        releaseDate?: string;
    } = $props();

    const formattedDate = $derived(
        releaseDate &&
            new Intl.DateTimeFormat('en-US', {
                dateStyle: 'long',
                timeZone: 'UTC',
            }).format(new Date(`${releaseDate}T00:00:00Z`)),
    );
</script>

<svelte:head>
    <title>{title} - Sedaia Designs</title>
    <meta name="description" content={description} />
</svelte:head>

<PageHeader {title} {description} {image} />

<section class="placeholder" aria-labelledby="placeholder-title">
    <h2 id="placeholder-title">This page is still under construction</h2>
    {#if formattedDate}
        <p>
            It is planned for publishing on <strong
                ><time datetime={releaseDate}>{formattedDate}</time></strong
            >.
        </p>
    {:else}
        <p>
            It is unknown when this page will be completed, please check back
            again later!
        </p>
    {/if}
    <img
        src={cdnUrl('/images/sakuraworking.avif')}
        alt="Sakura building the site"
        loading="lazy"
    />
</section>

<style lang="scss">
    @use 'mixins';

    .placeholder {
        @include mixins.section-column(var(--container-4xl));

        padding-block: 2.5rem 4rem;
        text-align: center;

        h2 {
            margin: 0 0 0.75rem;
            font-size: var(--text-3xl);
        }

        p {
            margin: 0 0 2rem;
            color: var(--color-text-1);
        }

        strong {
            color: var(--color-text-0);
        }

        img {
            display: block;
            width: min(100%, 48rem);
            margin-inline: auto;
            border-radius: var(--radius-2xl);
        }
    }
</style>
