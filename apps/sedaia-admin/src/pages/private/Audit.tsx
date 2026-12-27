import { Title } from '@solidjs/meta';
import { useContext } from 'solid-js';
import { canReviewAudit } from '~/lib/audit';
import { SessionContext } from '~/lib/session';
import AuditLog from '~/components/audit/AuditLog';

/**
 * The audit log, for every role: sudoers and root read all of it and review entries, and a user
 * reads their own activity and reports what they don't recognise.
 */
export default function AuditPage() {
    const session = useContext(SessionContext);
    const full = () => canReviewAudit(session?.session().role);

    return (
        <article class={'page page-wide page-panels'}>
            <Title>Activity - Sedaia Admin</Title>

            <header class={'page-header'}>
                <hgroup>
                    <h1>Activity</h1>
                    <p>
                        {full()
                            ? "Every account's sign-ins and changes."
                            : 'Sign-ins and changes on your account.'}
                    </p>
                </hgroup>
            </header>

            <AuditLog />
        </article>
    );
}
