import { Title } from '@solidjs/meta';
import { defineFileRoute } from '@solidjs/router/fs';

export const route = defineFileRoute('/dashboard', {
    info: { breadcrumb: 'Dashboard' },
});

export default function DashboardHome() {
    return (
        <article id={'dashboardHome'}>
            <Title>Home - Sedaia Admin</Title>
            <h1>Management Panel</h1>
        </article>
    );
}
