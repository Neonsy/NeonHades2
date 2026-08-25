// @ts-check
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap, { ChangeFreqEnum } from '@astrojs/sitemap';
import { loadEnv } from 'vite';

import tailwindcss from '@tailwindcss/vite';

const PUBLIC_SITE_ENV = 'PUBLIC_SITE_URL';
const LOCAL_SITE = 'http://127.0.0.1:4321';
const PROJECT_ROOT = fileURLToPath(new URL('./', import.meta.url));

/**
 * @param {'build' | 'dev'} command
 * @param {Record<string, string>} fileEnv
 */
function publicSite(command, fileEnv) {
    const configured = process.env[PUBLIC_SITE_ENV]?.trim() || fileEnv[PUBLIC_SITE_ENV]?.trim();
    if (!configured) {
        return LOCAL_SITE;
    }

    const url = new URL(configured);
    if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.pathname !== '/' ||
        url.search ||
        url.hash ||
        url.username ||
        url.password
    ) {
        throw new Error(`${PUBLIC_SITE_ENV} must be an absolute site origin such as https://example.com.`);
    }
    if (command === 'build' && url.protocol !== 'https:') {
        throw new Error(`${PUBLIC_SITE_ENV} must use HTTPS for production builds.`);
    }
    return url.href;
}

function steamPatchFallbackDate() {
    const publication = JSON.parse(readFileSync(new URL('./src/content/publication.json', import.meta.url), 'utf8'));
    const buildId = String(publication.source?.steamBuildId ?? '');
    const steamPatchesSource = readFileSync(new URL('./src/lib/steam-patches.ts', import.meta.url), 'utf8');
    const escapedBuildId = buildId.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    const match = steamPatchesSource.match(
        new RegExp(`'${escapedBuildId}'\\s*:\\s*\\{[\\s\\S]*?releasedOn:\\s*'(\\d{4}-\\d{2}-\\d{2})'`, 'u')
    );
    const releasedOn = match?.[1] ?? '2026-07-28';
    return `${releasedOn}T00:00:00.000Z`;
}

/**
 * @param {string[]} paths
 * @param {string} fallback
 */
function gitLastModified(paths, fallback) {
    try {
        const raw = execFileSync('git', ['log', '-1', '--format=%cI', '--', ...paths], {
            cwd: PROJECT_ROOT,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        if (raw) {
            const parsed = new Date(raw);
            if (!Number.isNaN(parsed.getTime())) {
                return parsed.toISOString();
            }
        }
    } catch {
        /* Fall back to the published Steam patch release date when git history is unavailable. */
    }
    return fallback;
}

const fallbackLastmod = steamPatchFallbackDate();
const headLastmod = gitLastModified(['.'], fallbackLastmod);
const lastmodByArea = {
    home: gitLastModified(
        ['src/pages/index.astro', 'src/content/publication.json', 'src/content/guide.ts'],
        headLastmod
    ),
    guide: gitLastModified(['src/content/guide.ts', 'src/pages/guide'], headLastmod),
    guideOverview: gitLastModified(['src/pages/guide/overview.astro', 'src/content/guide.ts'], headLastmod),
    knowledge: gitLastModified(['src/pages/knowledge/index.astro', 'src/content/publication.json'], headLastmod),
    publication: gitLastModified(['src/content/publication.json'], headLastmod),
};

/** @param {string} pathname */
function lastmodFor(pathname) {
    if (pathname === '/') {
        return lastmodByArea.home;
    }
    if (pathname === '/guide/overview/') {
        return lastmodByArea.guideOverview;
    }
    if (pathname.startsWith('/guide/')) {
        return lastmodByArea.guide;
    }
    if (pathname === '/knowledge/') {
        return lastmodByArea.knowledge;
    }
    if (pathname.startsWith('/knowledge/')) {
        return lastmodByArea.publication;
    }
    return headLastmod;
}

/** @param {string} pathname */
function sitemapPolicy(pathname) {
    const lastmod = lastmodFor(pathname);
    if (pathname === '/') {
        return { changefreq: ChangeFreqEnum.WEEKLY, priority: 1, lastmod };
    }
    if (pathname === '/guide/' || pathname === '/knowledge/') {
        return { changefreq: ChangeFreqEnum.WEEKLY, priority: 0.9, lastmod };
    }
    if (pathname === '/knowledge/builds/' || pathname === '/knowledge/tier-lists/') {
        return { changefreq: ChangeFreqEnum.WEEKLY, priority: 0.85, lastmod };
    }
    if (pathname.startsWith('/guide/')) {
        return { changefreq: ChangeFreqEnum.MONTHLY, priority: 0.78, lastmod };
    }
    if (pathname.startsWith('/knowledge/builds/')) {
        return { changefreq: ChangeFreqEnum.MONTHLY, priority: 0.72, lastmod };
    }
    if (pathname.startsWith('/knowledge/tier-lists/')) {
        return { changefreq: ChangeFreqEnum.MONTHLY, priority: 0.7, lastmod };
    }
    if (pathname.startsWith('/knowledge/records/')) {
        return { changefreq: ChangeFreqEnum.MONTHLY, priority: 0.62, lastmod };
    }
    if (pathname.startsWith('/knowledge/')) {
        return { changefreq: ChangeFreqEnum.MONTHLY, priority: 0.74, lastmod };
    }
    return { changefreq: ChangeFreqEnum.MONTHLY, priority: 0.5, lastmod };
}

// https://astro.build/config
const command = process.argv.includes('build') ? 'build' : 'dev';
const modeFlagIndex = process.argv.indexOf('--mode');
const mode = process.argv[modeFlagIndex + 1] ?? (command === 'build' ? 'production' : 'development');
const site = publicSite(command, loadEnv(mode, process.cwd(), ''));
export default defineConfig({
    site,
    trailingSlash: 'always',
    devToolbar: { enabled: false },
    integrations: [
        sitemap({
            filter(page) {
                const pathname = new URL(page).pathname;
                return pathname !== '/404' && pathname !== '/404/' && pathname !== '/404.html';
            },
            serialize(item) {
                return { ...item, ...sitemapPolicy(new URL(item.url).pathname) };
            },
        }),
    ],
    vite: {
        plugins: [tailwindcss()],
    },
});
