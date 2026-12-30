// Parses the plain-text release notes published by the product APIs into renderable blocks.
// The notes use a small Markdown subset: `- ` list items, blank-line separated paragraphs,
// and `inline code` spans. Everything else is kept as text (never rendered as HTML).

export interface NoteSpan {
    text: string;
    code: boolean;
}

export type NoteBlock =
    | { type: 'paragraph'; spans: NoteSpan[] }
    | { type: 'list'; items: NoteSpan[][] };

/** Splits a line into text and `code` spans. An unmatched backtick is kept as text. */
export function parseSpans(line: string): NoteSpan[] {
    const spans: NoteSpan[] = [];
    const pattern = /`([^`]+)`/g;
    let last = 0;
    for (const match of line.matchAll(pattern)) {
        if (match.index > last)
            spans.push({ text: line.slice(last, match.index), code: false });
        spans.push({ text: match[1], code: true });
        last = match.index + match[0].length;
    }
    if (last < line.length) spans.push({ text: line.slice(last), code: false });
    return spans;
}

/** Groups consecutive `- `/`* ` lines into lists and other consecutive lines into paragraphs. */
export function parseReleaseNotes(text: string): NoteBlock[] {
    const blocks: NoteBlock[] = [];
    let paragraph: string[] = [];

    const flushParagraph = () => {
        if (paragraph.length)
            blocks.push({
                type: 'paragraph',
                spans: parseSpans(paragraph.join(' ')),
            });
        paragraph = [];
    };

    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        const item = /^[-*]\s+(.*)$/.exec(line);
        if (item) {
            flushParagraph();
            const previous = blocks.at(-1);
            const spans = parseSpans(item[1]);
            if (previous?.type === 'list') previous.items.push(spans);
            else blocks.push({ type: 'list', items: [spans] });
        } else if (line) {
            paragraph.push(line);
        } else {
            flushParagraph();
        }
    }
    flushParagraph();
    return blocks;
}
