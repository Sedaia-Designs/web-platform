import { Link, Title } from '@solidjs/meta';
import { Loading } from 'solid-js';
import { inject } from '@vercel/analytics';
import { Router } from '~/router';
import '~/styles/apps.scss';
import Navigation from '~/components/sections/shared/navigation';
import Footer from '~/components/sections/shared/footer';

// Production only: in development, inject() loads its debug script from
// va.vercel-scripts.com, which the public asset rules do not allow.
if (import.meta.env.PROD) inject({ mode: 'production' });

// noinspection JSUnusedGlobalSymbols -- SolidJS uses this default export as the app entry point.
export default function App() {
    return (
        <Router>
            {(props) => (
                <>
                    <Title>Sedaia Designs</Title>
                    <Link rel={'icon'} href={'/embedded-images/favicon.ico'} />
                    <Navigation />

                    <Loading fallback={<main>Loading…</main>}>
                        {props.children}
                    </Loading>

                    <Footer />
                </>
            )}
        </Router>
    );
}
