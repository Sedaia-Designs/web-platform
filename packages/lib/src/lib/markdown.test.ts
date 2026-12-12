import { describe, expect, test } from 'vitest';
import { renderMarkdown } from './markdown.js';

describe('renderMarkdown', () => {
    test('renders headings, emphasis and lists', () => {
        expect(renderMarkdown('## Added\n\n- **Face** rig')).toBe(
            '<h2>Added</h2>\n<ul>\n<li><strong>Face</strong> rig</li>\n</ul>',
        );
    });

    test('renders GFM tables, task lists and strikethrough', () => {
        const html = renderMarkdown(
            '| a |\n| - |\n| 1 |\n\n- [x] done ~~old~~',
        );
        expect(html).toContain('<table>');
        expect(html).toContain('<td>1</td>');
        expect(html).toContain(
            '<input type="checkbox" disabled="" checked="" />',
        );
        expect(html).toContain('<del>old</del>');
    });

    test('escapes raw HTML', () => {
        const html = renderMarkdown(
            '<script>alert(1)</script>\n\nHi <img src=x onerror=alert(1)>',
        );
        expect(html).not.toContain('<script');
        expect(html).not.toContain('<img');
        expect(html).toContain('&lt;script&gt;');
    });

    test('drops dangerous link protocols', () => {
        expect(renderMarkdown('[x](javascript:alert(1))')).not.toContain(
            'javascript:',
        );
    });

    test('adds rel to links and autolinks', () => {
        expect(renderMarkdown('[site](https://example.com)')).toBe(
            '<p><a rel="noopener noreferrer" href="https://example.com">site</a></p>',
        );
        expect(renderMarkdown('See www.example.com')).toContain(
            '<a rel="noopener noreferrer" href="http://www.example.com">',
        );
        expect(renderMarkdown('<https://example.com>')).toContain(
            '<a rel="noopener noreferrer" href="https://example.com">',
        );
    });

    test('leaves links within the page alone', () => {
        const html = renderMarkdown('Note[^1]\n\n[^1]: Text');
        expect(html).toContain('<a href="#user-content-fn-1"');
        expect(html).not.toContain('rel=');
    });

    test('renders nothing for an empty source', () => {
        expect(renderMarkdown('')).toBe('');
    });
});
