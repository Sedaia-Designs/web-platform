<script lang="ts">
    import LegalDocument from '#lib/components/layout/LegalDocument.svelte';
</script>

<LegalDocument
    title="Privacy Policy"
    description="How the Sedaia Designs website and its service providers handle visitor data."
    updated="December 28, 2026"
>
    <section aria-labelledby="information-heading">
        <h2 id="information-heading">Information We Collect</h2>
        <p>
            Sedaia Designs does not ask you to provide personal information to
            browse this website. We do not maintain visitor profiles, sell
            personal information, or share it for advertising.
        </p>
        <p>
            Visiting a website still creates technical requests. Our service
            providers may process information such as your IP address, browser
            details, requested pages, and request times to deliver the site and
            keep their services secure.
        </p>
    </section>

    <section aria-labelledby="analytics-heading">
        <h2 id="analytics-heading">Website Analytics</h2>
        <p>
            We use Vercel Web Analytics to understand aggregate page views,
            referrers, approximate location, and browser and device types.
            Vercel Web Analytics does not use cookies for this purpose and
            reports anonymous usage data rather than identifying individual
            visitors. We do not use analytics to build personal profiles or
            track visitors across websites.
        </p>
    </section>

    <section aria-labelledby="providers-heading">
        <h2 id="providers-heading">Service Providers</h2>
        <p>
            This website is hosted by Vercel, which also passes the site's
            requests for product and render data on to our API. The API runs on
            Cloudflare Workers, and Cloudflare's network caches its responses.
            Cloudflare keeps short-lived logs of API requests, which we use only
            to find and fix errors.
        </p>
        <p>
            Our SQL database is hosted by Neon and reached through Cloudflare
            Hyperdrive. Images and product downloads are delivered from
            Cloudflare R2 through <code>assets.sedaia-designs.org</code>. A
            daily backup of the database is kept in private Cloudflare R2
            storage for 30 days, and an uptime monitor we run on Cloudflare
            checks that our services are working.
        </p>
        <p>
            The database holds website content, such as product releases and
            renders, and the accounts of the Sedaia Designs team members who
            manage that content. It holds no visitor profiles. Emails about
            those accounts are sent through Cloudflare Email Sending; we do not
            email visitors. The admin panel's own privacy notice, at
            <a href="https://admin.sedaia-designs.org/privacy"
                >admin.sedaia-designs.org/privacy</a
            >, covers team accounts.
        </p>
    </section>

    <section aria-labelledby="marketplaces-heading">
        <h2 id="marketplaces-heading">Marketplace Listings</h2>
        <p>
            Product pages show where a product can also be installed. When a
            product is listed on the JetBrains Marketplace, its page loads the
            official JetBrains install widget from
            <code>plugins.jetbrains.com</code>, so your browser contacts
            JetBrains when you open that page. JetBrains handles those requests
            under its own privacy policy.
        </p>
        <p>
            Products listed on Blender Extensions link to
            <code>extensions.blender.org</code>, run by the Blender Foundation.
            Your browser contacts Blender Extensions only when you follow one of
            those links or drag one into Blender.
        </p>
    </section>

    <section aria-labelledby="sharing-heading">
        <h2 id="sharing-heading">Sharing and Sale of Data</h2>
        <p>
            We do not sell visitor data or provide it to advertisers. Technical
            request data may be handled by the service providers named above
            (Vercel, Cloudflare and Neon), and by JetBrains or the Blender
            Foundation when you use a marketplace listing, as part of operating
            this website. We do not use it for targeted advertising.
        </p>
    </section>

    <section aria-labelledby="changes-heading">
        <h2 id="changes-heading">Changes</h2>
        <p>If our practices change, we will update this policy and its date.</p>
    </section>
</LegalDocument>
