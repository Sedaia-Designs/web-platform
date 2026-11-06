export const prerender = true;
export function GET() {
    return new Response(
        `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Sedaia Docs</title><link>https://docs.sedaia-designs.org/</link><description>Project documentation for Sakura Character Rig, Blender Dev, and Sakura Rig Utilities.</description></channel></rss>`,
        {
            headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
        },
    );
}
