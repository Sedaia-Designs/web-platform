<script lang="ts">
    import Anchor, {
        isExternalHref,
    } from '#lib/components/routing/Anchor.svelte';
    import { IconBundle } from '@sedaia/icons/svelte';
    import PageHeader from '#lib/components/layout/PageHeader.svelte';
    import { contactLinks } from '#lib/content/links.ts';
</script>

<svelte:head>
    <title>Contact - Sedaia Designs</title>
    <meta
        name="description"
        content="Contact Sakura Sedaia by email, Discord, or Telegram about commissions, products, or anything else."
    />
</svelte:head>

<PageHeader
    title="Contact me"
    description="Questions, commissions, or feedback? I'd love to hear from you."
    image="/images/headers/commissions-preview.avif"
/>

<section aria-labelledby="contact-methods-title">
    <h2 id="contact-methods-title">Contact Methods</h2>
    <p class="lead">Reach out directly through email, Discord, or Telegram.</p>
    <ul class="methods">
        {#each contactLinks as contact (contact.href)}
            <li>
                <Anchor class="method" href={contact.href}>
                    {#if contact.icon}
                        <span class="badge"
                            ><IconBundle name={contact.icon} /></span
                        >
                    {/if}
                    <span class="text">
                        <span class="label">
                            {contact.label}
                            {#if isExternalHref(contact.href)}<span
                                    aria-hidden="true">↗</span
                                >{/if}
                        </span>
                        <span class="description">{contact.description}</span>
                    </span>
                </Anchor>
            </li>
        {/each}
    </ul>
</section>

<style lang="scss">
    @use 'mixins';

    section {
        @include mixins.section-column(var(--container-4xl));
        padding-block: 2.5rem 4rem;

        h2 {
            margin: 0 0 0.5rem;
            font-size: var(--text-3xl);
        }
    }

    .methods {
        @include mixins.list-reset;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
        gap: 1rem;
    }

    // Anchor renders the cards, so they are reached with :global
    .methods :global(.method) {
        display: flex;
        align-items: center;
        gap: 1rem;
        height: 100%;
        padding: 1.25rem;
        color: var(--color-text-0);
        text-decoration: none;
        @include mixins.glass-card($interactive: true);
    }

    .badge {
        display: grid;
        place-items: center;
        width: 3rem;
        height: 3rem;
        flex-shrink: 0;
        border-radius: 50%;
        font-size: var(--text-2xl);
        color: var(--color-accent-0);
        background-color: hsl(from var(--color-accent-1) h s l / 15%);
    }

    .text {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .label {
        font-size: var(--text-lg);
        font-weight: var(--font-weight-bold);
    }

    .description {
        color: var(--color-text-1);
        overflow-wrap: anywhere;
    }
</style>
