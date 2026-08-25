/* Scoring and result markup shared by the inline knowledge search and the shell search palette. */

export type SearchDocument = {
    name: string;
    typeLabel: string;
    context: string;
    href: string;
    terms: string[];
    spoilerLevel: string;
    art: {
        kind: 'character' | 'material' | 'record';
        id: string;
        source: string;
        format?: 'raster';
        overlaySource?: string;
        tone: 'ember' | 'moon' | 'night' | 'thread' | 'violet';
    } | null;
};

const ignoredSearchWords = new Set([
    'a',
    'an',
    'are',
    'can',
    'do',
    'does',
    'for',
    'how',
    'i',
    'is',
    'my',
    'of',
    'the',
    'to',
    'what',
    'when',
    'where',
    'which',
    'why',
]);

export function normalize(value: string): string {
    return value
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLocaleLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

export function parseSearchDocuments(source: string | null | undefined): SearchDocument[] {
    try {
        const parsed: unknown = JSON.parse(source ?? '[]');
        return Array.isArray(parsed) ? (parsed as SearchDocument[]) : [];
    } catch {
        return [];
    }
}

/** Ranks documents for a query. Every meaningful word must appear in the name, type, or terms. */
export function rankSearch(documents: readonly SearchDocument[], rawQuery: string, limit: number): SearchDocument[] {
    const query = normalize(rawQuery);
    if (!query) return [];
    const queryWords = query.split(' ').filter(Boolean);
    const meaningfulWords = queryWords.filter((word) => !ignoredSearchWords.has(word));
    const words = meaningfulWords.length > 0 ? meaningfulWords : queryWords;
    return documents
        .map((document) => {
            const name = normalize(document.name);
            const terms = document.terms.map(normalize);
            const haystack = normalize([document.name, document.typeLabel, ...document.terms].join(' '));
            if (!words.every((word) => haystack.includes(word))) return { document, score: -1 };

            const strongestTermCoverage = Math.max(
                0,
                ...terms.map((term) => words.filter((word) => term.includes(word)).length)
            );
            const score =
                (name === query ? 1000 : 0) +
                (name.startsWith(query) ? 300 : 0) +
                (name.includes(query) ? 200 : 0) +
                (terms.some((term) => term === query) ? 180 : 0) +
                (terms.some((term) => term.includes(query)) ? 120 : 0) +
                words.filter((word) => name.includes(word)).length * 30 +
                strongestTermCoverage * 12 +
                words.length;
            return { document, score };
        })
        .filter((match) => match.score >= 0)
        .sort((a, b) => b.score - a.score || a.document.name.localeCompare(b.document.name))
        .slice(0, limit)
        .map((match) => match.document);
}

const subjectArtFor = (art: NonNullable<SearchDocument['art']>): HTMLSpanElement => {
    const element = document.createElement('span');
    element.className = `subject-art subject-art--${art.kind} subject-art--inline subject-art--${art.tone}`;
    element.ariaHidden = 'true';
    if (art.format === 'raster') {
        element.classList.add('subject-art--raster');
        if (art.source.includes('/characters/portraits/')) element.classList.add('subject-art--portrait-plate');
        else if (art.source.includes('/characters/')) element.classList.add('subject-art--character-cutout');
        element.dataset.subjectArtRaster = art.id;
        const core = document.createElement('img');
        core.className = 'subject-art__raster-core';
        core.src = art.source;
        core.alt = '';
        core.decoding = 'async';
        core.loading = 'lazy';
        element.append(core);
        if (art.overlaySource) {
            const effects = document.createElement('img');
            effects.className = 'subject-art__raster-effects';
            effects.src = art.overlaySource;
            effects.alt = '';
            effects.decoding = 'async';
            effects.loading = 'lazy';
            element.append(effects);
        }
        return element;
    }

    element.dataset.subjectArt = art.id;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', art.kind === 'character' ? '0 0 320 420' : '0 0 160 160');
    const baseId = art.id.startsWith('boon-')
        ? 'boon-scroll'
        : art.id === 'arcana'
          ? 'tarot-frame'
          : art.id === 'keepsake'
            ? 'charm-loop'
            : null;
    if (baseId) {
        const base = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        base.setAttribute('href', `/art/symbols/records.svg#${baseId}`);
        svg.append(base);
    }
    const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    symbol.setAttribute('href', `${art.source}#${art.id}`);
    svg.append(symbol);
    element.append(svg);
    return element;
};

/** One result row: artwork, name, short context, and the result type. */
export function renderSearchResult(result: SearchDocument): HTMLLIElement {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = result.href;
    if (result.art) link.append(subjectArtFor(result.art));
    const name = document.createElement('strong');
    name.textContent = result.name;
    const context = document.createElement('span');
    context.className = 'search-result-context';
    context.textContent = result.context.length > 160 ? `${result.context.slice(0, 157)}…` : result.context;
    const copy = document.createElement('span');
    copy.className = 'search-result-copy';
    copy.append(name, context);
    const meta = document.createElement('span');
    meta.className = 'search-result-type';
    meta.textContent = result.typeLabel;
    link.append(copy, meta);
    item.append(link);
    return item;
}
