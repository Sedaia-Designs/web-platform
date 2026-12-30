/** The restricted-area notice shown beside every sign-in step. */
export default function LoginNotice() {
    return (
        <div class={'notice'}>
            <p>
                <strong>Restricted area.</strong> This system is for authorized
                Sedaia Designs staff and partners only. Sign-in attempts are
                logged.
            </p>
            <p>
                Looking for the public site? Visit{' '}
                <a class={'link'} href={'https://sedaia-designs.org'}>
                    sedaia-designs.org
                </a>
                .
            </p>
        </div>
    );
}
