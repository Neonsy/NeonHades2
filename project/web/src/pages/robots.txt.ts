import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ site }) => {
    if (!site) {
        throw new Error('Astro.site is required to generate robots.txt.');
    }

    const sitemapUrl = new URL('/sitemap-index.xml', site).href;
    const body = [
        'User-agent: *',
        'Allow: /',
        'Disallow: /cdn-cgi/',
        'Disallow: /404',
        'Disallow: /404.html',
        `Sitemap: ${sitemapUrl}`,
        '',
    ].join('\n');

    return new Response(body, {
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
        },
    });
};
