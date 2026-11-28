import type { Progress } from '~/images/make-variants';

/**
 * A labelled progress bar with its percentage. While `active`, stripes move along the filled part,
 * so a long step that can't report its own progress still visibly shows that work is happening.
 */
export default function ProgressBar(props: {
    id: string;
    progress: Progress;
    active: boolean;
}) {
    const percent = () => Math.round(props.progress.fraction * 100);
    return (
        <div class={{ 'progress-bar': true, active: props.active }}>
            <label for={props.id}>{props.progress.label}</label>
            <progress id={props.id} max={1} value={props.progress.fraction}>
                {percent()}%
            </progress>
            <span class={'progress-percent'} aria-hidden={'true'}>
                {percent()}%
            </span>
        </div>
    );
}
