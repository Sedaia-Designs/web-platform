import { IconBundle } from '@sedaia/icons/solid';
import { Anchor } from '@sedaia/ui';

export default function BugReporting(props: {
    issuesLink: string;
    projectName: string;
}) {
    return (
        <section id="bug-reports">
            <h2>Feedback, Suggestions, or Issues?</h2>
            <p>
                Report or submit any feedback, feature suggestions, or issues to
                the repository
            </p>
            <Anchor href={props.issuesLink} emboss={true}>
                <IconBundle name={'github'} /> {props.projectName} Issues
            </Anchor>
        </section>
    );
}
