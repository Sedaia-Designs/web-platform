import type { SessionResponse } from '@sedaia/types/api/v2/responses';
import type { AccountRole } from '@sedaia/types/database';
import { formatTime } from '~/lib/dates';

const ROLE_NAMES: Record<AccountRole, string> = {
    root: 'Root',
    sudoer: 'Sudoer',
    user: 'User',
};

/** The signed-in user's account and when their session ends. */
export default function AccountSummary(props: { user: SessionResponse }) {
    return (
        <section class={'home-section'} aria-labelledby={'home-account'}>
            <h2 id={'home-account'}>Your account</h2>
            <dl class={'account-summary'}>
                <div>
                    <dt>Name</dt>
                    <dd>{props.user.displayName}</dd>
                </div>
                <div>
                    <dt>Username</dt>
                    <dd>{props.user.username}</dd>
                </div>
                <div>
                    <dt>Role</dt>
                    <dd>{ROLE_NAMES[props.user.role]}</dd>
                </div>
                <div>
                    <dt>Session ends</dt>
                    <dd>{formatTime(props.user.absoluteExpiresAt)}</dd>
                </div>
            </dl>
        </section>
    );
}
