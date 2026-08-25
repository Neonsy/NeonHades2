import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const indexNowEndpoint = 'https://api.indexnow.org/indexnow';
export const indexNowKey = '5ee8d14e6b745ec3e0b2df615f148ee8';
export const defaultSiteUrl = 'https://hades2.guide.neonspace.dev';

const defaultDistDir = fileURLToPath(new URL('../dist', import.meta.url));
const validKeyPattern = /^[a-f0-9]{32}$/u;
const maxUrlsPerRequest = 10_000;

export function parseLocUrls(xml, origin = defaultSiteUrl) {
    const expectedOrigin = new URL(origin).origin;
    const urls = [];
    const seen = new Set();
    for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/gu)) {
        const raw = match[1]?.trim();
        if (!raw) {
            continue;
        }
        let parsed;
        try {
            parsed = new URL(raw);
        } catch {
            continue;
        }
        if (parsed.origin !== expectedOrigin || seen.has(parsed.href)) {
            continue;
        }
        seen.add(parsed.href);
        urls.push(parsed.href);
    }
    return urls;
}

export async function readSitemapUrls(distDir = defaultDistDir, origin = defaultSiteUrl, io = {}) {
    const read = io.readFile ?? readFile;
    const expectedOrigin = new URL(origin).origin;
    const indexXml = await read(join(distDir, 'sitemap-index.xml'), 'utf8');
    const childSitemaps = parseLocUrls(indexXml, expectedOrigin);
    if (childSitemaps.length === 0) {
        throw new Error('No child sitemap entries were found in dist/sitemap-index.xml');
    }

    const urls = [];
    const seen = new Set();
    for (const childUrl of childSitemaps) {
        const pathname = new URL(childUrl).pathname.replace(/^\/+/u, '');
        if (!pathname || pathname.includes('..')) {
            throw new Error(`Invalid child sitemap path "${childUrl}" in dist/sitemap-index.xml`);
        }
        const childXml = await read(join(distDir, pathname), 'utf8');
        for (const pageUrl of parseLocUrls(childXml, expectedOrigin)) {
            if (seen.has(pageUrl)) {
                continue;
            }
            seen.add(pageUrl);
            urls.push(pageUrl);
        }
    }

    if (urls.length === 0) {
        throw new Error('No site URLs were found in built sitemaps');
    }
    if (urls.length > maxUrlsPerRequest) {
        throw new Error(`Sitemap URL count ${urls.length} exceeds the IndexNow limit of ${maxUrlsPerRequest}`);
    }
    return urls;
}

export function parseUrlList(entries, origin = defaultSiteUrl) {
    const expectedOrigin = new URL(origin).origin;
    const rawList = Array.isArray(entries) ? entries : String(entries ?? '').split(',');
    const urls = [];
    const seen = new Set();
    for (const entry of rawList) {
        const raw = String(entry ?? '').trim();
        if (!raw) {
            continue;
        }
        let parsed;
        try {
            parsed = raw.startsWith('/') ? new URL(raw, expectedOrigin) : new URL(raw);
        } catch {
            throw new Error(`Invalid IndexNow URL "${raw}"`);
        }
        if (parsed.origin !== expectedOrigin) {
            throw new Error(`IndexNow URL "${parsed.href}" does not belong to ${expectedOrigin}`);
        }
        if (seen.has(parsed.href)) {
            continue;
        }
        seen.add(parsed.href);
        urls.push(parsed.href);
    }
    if (urls.length === 0) {
        throw new Error('No valid URLs were provided for IndexNow');
    }
    if (urls.length > maxUrlsPerRequest) {
        throw new Error(`URL count ${urls.length} exceeds the IndexNow limit of ${maxUrlsPerRequest}`);
    }
    return urls;
}

export function parseIndexNowArgs(argv = []) {
    let dryRun = false;
    let urls;
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        if (arg === '--dry-run') {
            dryRun = true;
        } else if (arg === '--urls' || arg.startsWith('--urls=')) {
            const value = arg === '--urls' ? argv[(index += 1)] : arg.slice('--urls='.length);
            if (!value || value.startsWith('--')) {
                throw new Error('Missing comma-separated value after --urls');
            }
            urls = value
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean);
            if (urls.length === 0) {
                throw new Error('Expected at least one URL after --urls');
            }
        } else {
            throw new Error(`Unknown IndexNow argument "${arg}". Expected: --dry-run or --urls`);
        }
    }
    return { dryRun, urls };
}

export async function readIndexNowKey(keyFilePath, expectedKey = indexNowKey, io = {}) {
    const read = io.readFile ?? readFile;
    const content = (await read(keyFilePath, 'utf8')).trim();
    if (!validKeyPattern.test(content) || content !== expectedKey) {
        throw new Error('The built IndexNow key file does not match the configured key');
    }
    return content;
}

export function buildIndexNowPayload(origin, key, urls) {
    const parsedOrigin = new URL(origin);
    return {
        host: parsedOrigin.host,
        key,
        keyLocation: new URL(`/${key}.txt`, parsedOrigin.origin).href,
        urlList: urls,
    };
}

export async function submitIndexNow(options = {}, io = {}) {
    const origin = options.origin ?? process.env.PUBLIC_SITE_URL ?? defaultSiteUrl;
    const key = options.key ?? indexNowKey;
    const endpoint = options.endpoint ?? indexNowEndpoint;
    const distDir = options.distDir ?? defaultDistDir;
    const timeoutMs = options.timeoutMs ?? 15_000;
    const dryRun = Boolean(options.dryRun);
    const read = io.readFile ?? readFile;
    const request = io.fetch ?? fetch;

    const verifiedKey = await readIndexNowKey(join(distDir, `${key}.txt`), key, { readFile: read });
    const urls = options.urls
        ? parseUrlList(options.urls, origin)
        : await readSitemapUrls(distDir, origin, { readFile: read });

    const payload = buildIndexNowPayload(origin, verifiedKey, urls);
    if (dryRun) {
        return {
            status: 0,
            urlCount: urls.length,
            host: payload.host,
            keyLocation: payload.keyLocation,
            dryRun: true,
            payload,
        };
    }

    const response = await request(endpoint, {
        method: 'POST',
        headers: {
            'content-type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status !== 200 && response.status !== 202) {
        const rawBody = typeof response.text === 'function' ? await response.text().catch(() => '') : '';
        const body = rawBody.trim().slice(0, 200);
        const suffix = body ? ` (${body})` : '';
        throw new Error(`IndexNow rejected the notification with HTTP ${response.status}${suffix}`);
    }

    return {
        status: response.status,
        urlCount: urls.length,
        host: payload.host,
        keyLocation: payload.keyLocation,
        dryRun: false,
    };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const args = parseIndexNowArgs(process.argv.slice(2));
        const result = await submitIndexNow(args);
        if (result.dryRun) {
            if (process.env.GITHUB_OUTPUT) {
                await appendFile(process.env.GITHUB_OUTPUT, `status=dry-run\nurl_count=${result.urlCount}\n`);
            }
            process.stdout.write(`IndexNow dry run: ${result.urlCount} URLs for ${result.host}\n`);
        } else {
            if (process.env.GITHUB_OUTPUT) {
                await appendFile(
                    process.env.GITHUB_OUTPUT,
                    `status=submitted\nurl_count=${result.urlCount}\nhttp_status=${result.status}\n`
                );
            }
            process.stdout.write(
                `IndexNow accepted ${result.urlCount} URLs for ${result.host} (HTTP ${result.status})\n`
            );
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (process.env.GITHUB_OUTPUT) {
            await appendFile(process.env.GITHUB_OUTPUT, 'status=failed\n');
        }
        console.error(`IndexNow notification failed: ${message}`);
        process.exitCode = 1;
    }
}
