import { Link, Title } from '@solidjs/meta';
import { Loading } from 'solid-js';
import { Router } from '~/router';
import '~/styles/apps.scss';
import Navigation from '~/components/sections/shared/navigation';
import Footer from "~/components/sections/shared/footer";

// noinspection JSUnusedGlobalSymbols -- SolidJS uses this default export as the app entry point.
export default function App() {
    return (
        <Router>
            {(props) => (
                <>
                    <Title>Sedaia Business</Title>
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
