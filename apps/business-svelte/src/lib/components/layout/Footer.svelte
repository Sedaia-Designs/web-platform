<script lang="ts">
    // Site footer: link columns for every section of the site, then the copyright and legal links.
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import { socialLinks } from '#lib/content/links.ts';
    import { products } from '#lib/content/products/index.ts';

    interface FooterLink {
        label: string;
        href: string;
    }

    const columns: { title: string; links: FooterLink[] }[] = [
        {
            title: 'Site',
            links: [
                { label: 'Home', href: '/' },
                { label: 'Contact', href: '/contact' },
                { label: 'Portfolio', href: 'https://sakura-sedaia.com' },
            ],
        },
        {
            title: 'Products',
            links: [
                { label: 'All products', href: '/products' },
                ...products.map(({ name, href }) => ({ label: name, href })),
            ],
        },
        {
            title: 'Creations',
            links: [
                { label: 'All creations', href: '/creations' },
                { label: 'Renders', href: '/creations/renders' },
            ],
        },
        {
            title: 'Extras',
            links: [
                { label: 'Extras', href: '/extras' },
                {
                    label: 'Documentation',
                    href: 'https://docs.sedaia-designs.org',
                },
            ],
        },
        {
            title: 'Social',
            links: socialLinks.map(({ label, href }) => ({ label, href })),
        },
    ];

    const year = new Date().getFullYear();
</script>

<footer>
    <nav class="columns" aria-label="Footer">
        {#each columns as column (column.title)}
            <div>
                <h2>{column.title}</h2>
                <ul>
                    {#each column.links as link (link.href)}
                        <li><Anchor href={link.href}>{link.label}</Anchor></li>
                    {/each}
                </ul>
            </div>
        {/each}
    </nav>
    <div class="legal">
        <p>Copyright © {year} Sedaia Designs, All Rights Reserved</p>
        <ul>
            <li>
                <Anchor href="/legal/terms">Terms and Conditions</Anchor>
            </li>
            <li><Anchor href="/legal/privacy">Privacy Policy</Anchor></li>
        </ul>
    </div>
</footer>

<style lang="scss">
    @use 'mixins';

    footer {
        margin-top: 2rem;
        padding-block: 3rem 2rem;
        background-color: var(--color-surface-nav);
    }

    .columns {
        @include mixins.section-column;

        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
        gap: 2rem;

        h2 {
            margin: 0 0 0.75rem;
            color: var(--color-accent-0);
            font-size: var(--text-sm);
            letter-spacing: var(--tracking-widest);
            text-transform: uppercase;
        }

        ul {
            @include mixins.list-reset;
        }

        li + li {
            margin-top: 0.5rem;
        }
    }

    .legal {
        @include mixins.section-column;

        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 0.5rem 1.5rem;
        margin-top: 2.5rem;
        padding-top: 1.5rem;
        border-top: 1px solid hsl(from var(--color-accent-0) h s l / 20%);
        color: var(--color-text-1);
        font-size: var(--text-sm);

        p {
            margin: 0;
        }

        ul {
            @include mixins.list-reset;

            display: flex;
            flex-wrap: wrap;
            gap: 0.5rem 1.5rem;
        }
    }
</style>
