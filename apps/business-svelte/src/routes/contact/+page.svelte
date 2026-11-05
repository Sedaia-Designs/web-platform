<script lang="ts">
    import Icon from '#lib/components/layout/Icon.svelte';
    import PageHeader from '#lib/components/layout/PageHeader.svelte';
    import { contactLinks } from '#lib/content/links.ts';

    const isExternal = (href: string) => /^https?:\/\//.test(href);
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
                <a
                    class="method"
                    href={contact.href}
                    target={isExternal(contact.href) ? '_blank' : undefined}
                    rel={isExternal(contact.href) ? 'noopener noreferrer' : undefined}
                >
                    {#if contact.icon}
                        <span class="badge"><Icon name={contact.icon} /></span>
                    {/if}
                    <span class="text">
                        <span class="label">
                            {contact.label}
                            {#if isExternal(contact.href)}<span aria-hidden="true">↗</span>{/if}
                        </span>
                        <span class="description">{contact.description}</span>
                    </span>
                </a>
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

    .lead {
        margin: 0 0 1.5rem;
        color: var(--color-text-1);
    }

    .methods {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
        gap: 1rem;
    }

    .method {
        display: flex;
        align-items: center;
        gap: 1rem;
        height: 100%;
        padding: 1.25rem;
        border-radius: var(--radius-2xl);
        color: var(--color-text-0);
        text-decoration: none;
        background-color: var(--color-surface-1);
        transition-property: transform, filter;
        @include mixins.glass($outline-color: hsl(302 93% 78% / 25%), $gloss-color: hsl(302 100% 90% / 0.05));

        &:hover,
        &:focus-visible {
            transform: translateY(-2px);
            // A filter glow keeps the glass mixin's inset box-shadow intact
            filter: drop-shadow(0 0 0.5rem hsl(from var(--color-accent-1) h s l / 40%));
        }

        &:focus-visible {
            outline: 0.125rem solid var(--color-accent-0);
            outline-offset: 0.125rem;
        }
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
