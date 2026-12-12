import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';

/**
 * Renders Markdown with GitHub Flavored Markdown (tables, task lists, strikethrough, autolinks,
 * footnotes). Raw HTML is escaped and dangerous link protocols are dropped, so the result needs no
 * separate sanitizer. Links leaving the page get `rel="noopener noreferrer"`.
 */
export function renderMarkdown(source: string): string {
    const html = micromark(source, {
        extensions: [gfm()],
        htmlExtensions: [gfmHtml()],
    });
    // Raw HTML is escaped, so every <a> in the output is one micromark wrote.
    return html.replace(
        /<a href="(?!#)/g,
        '<a rel="noopener noreferrer" href="',
    );
}
