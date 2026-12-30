import { Title } from '@solidjs/meta';
import { For, Show, useContext } from 'solid-js';
import { sections } from '~/lib/dashboard';
import { SessionContext } from '~/lib/session';
import AccountSummary from '~/components/home/AccountSummary';
import ApplicationCard from '~/components/home/ApplicationCard';
import ProjectList from '~/components/home/ProjectList';
import HomeStats from '~/components/home/HomeStats';

/** The dashboard's own page: who is signed in, the panel's tools and the projects they manage. */
export default function DashboardHome() {
    const session = useContext(SessionContext);
    const applications = () =>
        sections(session?.session().role).flatMap(
            (section) => section.routes ?? [],
        );

    return (
        <article class={'page page-panels'}>
            <Title>Home - Sedaia Admin</Title>

            <header class={'page-header'}>
                <hgroup>
                    <h1>Management Panel</h1>
                    <Show when={session?.session()}>
                        {(user) => <p>Welcome back, {user().displayName}.</p>}
                    </Show>
                </hgroup>
            </header>

            <Show when={session?.session()}>
                {(user) => <AccountSummary user={user()} />}
            </Show>

            <section
                class={'home-section'}
                aria-labelledby={'home-applications'}
            >
                <h2 id={'home-applications'}>Applications</h2>
                <ul class={'application-grid'}>
                    <For each={applications()} keyed={(route) => route.name}>
                        {(route) => (
                            <li>
                                <ApplicationCard route={route()} />
                            </li>
                        )}
                    </For>
                </ul>
            </section>

            <section class={'home-section'} aria-labelledby={'home-projects'}>
                <h2 id={'home-projects'}>Your projects</h2>
                <ProjectList />
            </section>

            <section class={'home-section'} aria-labelledby={'home-analytics'}>
                <h2 id={'home-analytics'}>Analytics</h2>
                <HomeStats />
            </section>
        </article>
    );
}
