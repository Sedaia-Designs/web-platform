/** A text edit: the new text and where the caret goes. */
export interface TextEdit {
    text: string;
    caret: number;
}

/**
 * The heading level a new section takes in `source`: the lowest ATX level already used outside
 * fenced code, since that's where `changelogSections` splits, or `##` in a document without one.
 */
export function sectionLevel(source: string): number {
    let fence: string | undefined;
    let lowest: number | undefined;
    for (const line of source.split('\n')) {
        const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
        if (opening !== undefined) {
            if (fence === undefined) fence = opening;
            else if (
                opening[0] === fence[0] &&
                opening.length >= fence.length
            ) {
                fence = undefined;
            }
            continue;
        }
        if (fence !== undefined) continue;
        const hashes = /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(line)?.[1];
        if (hashes !== undefined) {
            lowest = Math.min(lowest ?? 6, hashes.length);
        }
    }
    return lowest ?? 2;
}

/**
 * Inserts a section heading at the caret, on its own line with a blank line before and after it,
 * replacing any selected text. The caret lands on the empty line below it, ready for the
 * section's text.
 *
 * @param source The document.
 * @param start The selection's start.
 * @param end The selection's end; the same as `start` without a selection.
 * @param title The heading's text, such as `Added`.
 */
export function insertHeading(
    source: string,
    start: number,
    end: number,
    title: string,
): TextEdit {
    const before = source.slice(0, start).replace(/[ \t]*\n*$/, '');
    const after = source.slice(end).replace(/^[ \t]*\n*/, '');
    const heading = `${'#'.repeat(sectionLevel(source))} ${title}`;
    const lead = before === '' ? '' : `${before}\n\n`;
    const body = `${lead}${heading}\n\n`;
    return {
        text: after === '' ? body : `${body}\n\n${after}`,
        caret: body.length,
    };
}
