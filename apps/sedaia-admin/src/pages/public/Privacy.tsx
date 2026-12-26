import { Title } from '@solidjs/meta';
import { paths } from '~/router';

/**
 * The admin panel's privacy notice. It describes what the API does, so a change to what an
 * account stores, when it is emailed or how long data is kept changes this page and its date.
 */
export default function Privacy() {
    return (
        <main id={'privacy'}>
            <Title>Sedaia Designs - Privacy Notice</Title>

            <article>
                <h1>Admin Panel Privacy Notice</h1>
                <p>Last updated December 26, 2026</p>

                <section aria-labelledby={'privacy-who'}>
                    <h2 id={'privacy-who'}>Who this covers</h2>
                    <p>
                        This notice is for people with a Sedaia Designs Admin
                        account: invited staff and collaborators. The panel is
                        not open for sign-up.
                    </p>
                </section>

                <section aria-labelledby={'privacy-stored'}>
                    <h2 id={'privacy-stored'}>What we store</h2>
                    <ul>
                        <li>
                            Your account: username, display name, email address
                            (the root account has none), role, when it was
                            created, whether it is disabled, and recent failed
                            sign-in attempts and lockouts. A new email address
                            you enter is kept beside the old one until you
                            confirm it, cancel it, or its link expires a day
                            later.
                        </li>
                        <li>A hash of your password, never the password.</li>
                        <li>
                            Your passkeys: the public key and technical details
                            about it, its nickname and kind, and when it was
                            added and last used. The private key stays on your
                            device.
                        </li>
                        <li>
                            Your sessions: your IP address, your browser's
                            description of itself (user agent), and when each
                            session started, was last active, expires and was
                            signed out.
                        </li>
                        <li>
                            Your invite: who sent it, and when it was sent,
                            expires, and was used or revoked. Only a hash of its
                            link is kept.
                        </li>
                        <li>
                            An audit log of sign-in attempts, including failed
                            ones, and of account and admin actions: the
                            username, time, IP address, user agent, the session
                            that acted, result and details of the action. On the
                            Activity page you can see your own entries and the
                            successful ones about your account, and you can
                            report an entry you don't recognise.
                        </li>
                        <li>
                            Reviews of audit-log entries: your report of one, or
                            a sudoer's or the root account's status and note on
                            one, and who made each review.
                        </li>
                        <li>
                            What you do in the panel may be recorded against
                            your account, such as the files you upload and the
                            access you give others.
                        </li>
                    </ul>
                    <p>
                        Signing in sets one cookie, which keeps your session.
                        Your browser also stores your list of recently used
                        tools; that list is not sent to us.
                    </p>
                </section>

                <section aria-labelledby={'privacy-email'}>
                    <h2 id={'privacy-email'}>Your email address</h2>
                    <p>
                        In the panel, you see it on your account page, and
                        sudoers and the root account see it on the Users page.
                        You can change it on your account page, after entering
                        your password. The new address gets a link, and the
                        change takes effect only once the link is opened.
                    </p>
                    <p>
                        It is used only to send your invite link, the link that
                        confirms a new address, and security notices, when:
                    </p>
                    <ul>
                        <li>your password changes;</li>
                        <li>
                            a passkey is added to or removed from your account;
                        </li>
                        <li>your other sessions are signed out;</li>
                        <li>
                            a new email address is entered, and again when it is
                            confirmed; both notices go to the old address.
                        </li>
                    </ul>
                    <p>
                        If you are a sudoer, or the root account and it has an
                        email address, you are also emailed when a user reports
                        an audit-log entry. That email gives only the action,
                        when it happened and a link to the entry, never an IP
                        address, user agent or details.
                    </p>
                    <p>
                        The same sudoers and root account are emailed when one
                        of our sites or services is down, and when it recovers.
                        The uptime monitor that sends these keeps a copy of
                        those email addresses in a Cloudflare Durable Object, so
                        it can still reach you when the panel or database is
                        down. The addresses are the only personal data it
                        stores. Each recipient is sent a blind copy, so no one
                        sees another's address.
                    </p>
                    <p>
                        The invite link sets up a new account. It works once and
                        expires after 24 hours. Email is never used to sign in
                        to an account that is set up, or to recover one. We
                        don't use your address for marketing, or share it beyond
                        the providers that store it and send the email.
                    </p>
                    <p>
                        Account emails come from
                        accounts@noreply.sedaia-designs.org and outage emails
                        from alerts@noreply.sedaia-designs.org, through
                        Cloudflare Email Sending.
                    </p>
                </section>

                <section aria-labelledby={'privacy-providers'}>
                    <h2 id={'privacy-providers'}>Service providers</h2>
                    <p>
                        The panel and its API run on Cloudflare Workers, the
                        database is hosted by Neon, email is sent through
                        Cloudflare Email Sending, and the daily backup copies of
                        the database are stored in Cloudflare R2. These
                        providers process the data needed to run those services,
                        including technical information about your requests.
                    </p>
                </section>

                <section aria-labelledby={'privacy-retention'}>
                    <h2 id={'privacy-retention'}>How long we keep it</h2>
                    <p>
                        Account data is kept while the account exists, including
                        while it is disabled. A passkey you remove is deleted. A
                        session's record is deleted about a day after the
                        session expires or is signed out. Audit-log entries are
                        deleted a year after they were made, together with their
                        reviews. Invite records are not deleted automatically,
                        even after an invite has ended. If the account that made
                        a review is ever removed, the review stays without
                        naming it.
                    </p>
                    <p>
                        Daily copies of the whole database, including account
                        data, are kept in a private Cloudflare R2 bucket for 30
                        days, then deleted, so data deleted from the panel can
                        remain in a backup for up to 30 days.
                    </p>
                    <p>
                        The panel has no way to delete an account. You can ask a
                        sudoer or the root account holder to remove yours. Audit
                        log entries, including your username, are kept after an
                        account is removed, until they are a year old.
                    </p>
                </section>

                <section aria-labelledby={'privacy-changes'}>
                    <h2 id={'privacy-changes'}>Changes</h2>
                    <p>
                        If our practices change, we will update this notice and
                        its date.
                    </p>
                </section>

                <p>
                    <a class={'link'} href={String(paths.login())}>
                        Back to sign in
                    </a>
                </p>
            </article>
        </main>
    );
}
