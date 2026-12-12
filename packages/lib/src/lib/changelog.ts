/** One section of a changelog: a highest-level heading and the text under it. */
export interface ChangelogSection {
    title: string;
    body: string;
}

/** A changelog split on its highest-level headings. */
export interface ChangelogSections {
    /** Text before the first heading. */
    intro: string;
    sections: ChangelogSection[];
}

const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;

interface Heading {
    line: number;
    level: number;
    title: string;
}

function headingTitle(content: string | undefined): string {
    if (!content) return '';
    // A closing sequence of #s must follow a space or tab, or be the whole content.
    if (/^#+$/.test(content)) return '';
    return content.replace(/[ \t]+#+$/, '').trim();
}

function findHeadings(lines: string[]): Heading[] {
    const headings: Heading[] = [];
    let fence: { char: string; length: number } | null = null;

    lines.forEach((line, index) => {
        if (fence) {
            const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
            if (
                close &&
                close[1][0] === fence.char &&
                close[1].length >= fence.length
            )
                fence = null;
            return;
        }

        const open = line.match(FENCE_OPEN);
        // A backtick fence's info string can't contain backticks.
        if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
            fence = { char: open[1][0], length: open[1].length };
            return;
        }

        const heading = line.match(ATX_HEADING);
        if (heading) {
            headings.push({
                line: index,
                level: heading[1].length,
                title: headingTitle(heading[2]),
            });
        }
    });

    return headings;
}

/**
 * Splits a Markdown changelog on its highest-level ATX headings (`## Added`, or `### Added` in a
 * block cut from a Keep a Changelog file). Headings inside fenced code are ignored, and the intro
 * and bodies are trimmed. Section titles may repeat.
 */
export function changelogSections(source: string): ChangelogSections {
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const headings = findHeadings(lines);
    if (headings.length === 0) return { intro: source.trim(), sections: [] };

    const level = Math.min(...headings.map((heading) => heading.level));
    const splits = headings.filter((heading) => heading.level === level);
    const text = (from: number, to: number) =>
        lines.slice(from, to).join('\n').trim();

    return {
        intro: text(0, splits[0].line),
        sections: splits.map((heading, index) => ({
            title: heading.title,
            body: text(
                heading.line + 1,
                splits[index + 1]?.line ?? lines.length,
            ),
        })),
    };
}
