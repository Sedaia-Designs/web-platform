import { defineFileRoute } from '@solidjs/router/fs';
import { JSX } from '@solidjs/web';

// Gives every page under /dashboard a "Dashboard" crumb; the index page's crumb replaces it
export const route = defineFileRoute('/dashboard', {
    info: { breadcrumb: 'Dashboard' },
});

interface DashboardProps {
    children: JSX.Element;
}

export default function Dashboard(props: DashboardProps) {
    return <>{props.children}</>;
}
