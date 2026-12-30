/**
 * Returns to the password form, for steps this panel can't complete yet or a
 * passkey step whose pre-login session ran out.
 */
export default function StartOver(props: {
    onStartOver: (e: SubmitEvent) => void;
}) {
    return (
        <form onSubmit={(e) => props.onStartOver(e)}>
            <input type={'submit'} value={'Start over'} />
        </form>
    );
}
