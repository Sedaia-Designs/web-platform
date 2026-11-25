import { Title } from '@solidjs/meta';
import { defineFileRoute } from '@solidjs/router/fs';

export const route = defineFileRoute('/dashboard/renders', {
    info: { breadcrumb: 'Renders' },
});

export default function Renders() {
    return (
        <article>
            <Title>Renders - Sedaia Admin</Title>
        </article>
    );
}
