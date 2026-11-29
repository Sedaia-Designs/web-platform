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

/**
 * Returns to the password form, for steps this panel can't complete yet or a
 * passkey step whose pre-login session ran out.
 */
export function StartOver(props: { onStartOver: (e: SubmitEvent) => void }) {
    return (
        <form onSubmit={(e) => props.onStartOver(e)}>
            <input type={'submit'} value={'Start over'} />
        </form>
    );
}
