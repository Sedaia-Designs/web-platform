import { Title } from '@solidjs/meta';
import StandardHeader from '~/components/sections/shared/standard-header';

export default function Web() {
    return (
        <main>
            <Title>Privacy Policy</Title>
            <StandardHeader title={'Privacy Policy'} />
            <article id={'privacy-policy'}>
                <h1>Privacy Policy</h1>
                <p>Last updated: October 6, 2026</p>

                <section aria-labelledby="information-heading">
                    <h2 id="information-heading">Information We Collect</h2>
                    <p>
                        Sedaia Designs does not ask you to provide personal
                        information to browse this website. We do not maintain
                        visitor profiles, sell personal information, or share it
                        for advertising.
                    </p>
                    <p>
                        Visiting a website still creates technical requests. Our
                        service providers may process information such as your
                        IP address, browser details, requested pages, and
                        request times to deliver the site and keep their
                        services secure.
                    </p>
                </section>

                <section aria-labelledby="analytics-heading">
                    <h2 id="analytics-heading">Website Analytics</h2>
                    <p>
                        We use Vercel Web Analytics to understand aggregate page
                        views, referrers, approximate location, and browser and
                        device types. Vercel Web Analytics does not use cookies
                        for this purpose and reports anonymous usage data rather
                        than identifying individual visitors. We do not use
                        analytics to build personal profiles or track visitors
                        across websites.
                    </p>
                </section>

                <section aria-labelledby="providers-heading">
                    <h2 id="providers-heading">Service Providers</h2>
                    <p>
                        Our API is hosted on Google Cloud, our SQL database is
                        hosted by Neon, and our images are delivered through
                        Cloudflare R2. These providers process the technical
                        information needed to serve requests, store website
                        content, and operate their services. Our database is
                        used for website content, not visitor profiles.
                    </p>
                </section>

                <section aria-labelledby="sharing-heading">
                    <h2 id="sharing-heading">Sharing and Sale of Data</h2>
                    <p>
                        We do not sell visitor data or provide it to
                        advertisers. Technical request data may be handled by
                        the service providers named above as part of operating
                        this website. We do not use it for targeted advertising.
                    </p>
                </section>

                <section aria-labelledby="changes-heading">
                    <h2 id="changes-heading">Changes</h2>
                    <p>
                        If our practices change, we will update this policy and
                        its date.
                    </p>
                </section>
            </article>
        </main>
    );
}
