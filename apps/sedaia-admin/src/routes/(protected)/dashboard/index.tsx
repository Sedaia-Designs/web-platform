import { Title } from '@solidjs/meta';
import { defineFileRoute } from '@solidjs/router/fs';

export const route = defineFileRoute('/dashboard', {
    info: { breadcrumb: 'Dashboard' },
});

export default function DashboardHome() {
    return (
        <main>
            <Title>Home - Sedaia Admin</Title>
            <h1>Management Panel</h1>
        </main>
    );
}
