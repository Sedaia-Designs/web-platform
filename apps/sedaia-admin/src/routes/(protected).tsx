import {defineFileRoute} from "@solidjs/router/fs";

export const route = defineFileRoute('/', {
    // pattern only types params; the real path comes from the file
    // the session query that throws redirect(...)
});

type ProtectedProps = {}

export default function Protected(props: ProtectedProps) {
    // read requireUser() again here, and render props.children inside <Show when={user()}>
}