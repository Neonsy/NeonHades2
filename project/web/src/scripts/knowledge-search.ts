import { captureInitialFragment, queueFragmentScroll, restoreInitialFragment } from './view-fragment-navigation';
import { normalize, parseSearchDocuments, rankSearch, renderSearchResult, type SearchDocument } from './search-core';

/* Inline search on the home and knowledge pages. The shell palette shares the same /search-index.json payload. */
const input = document.querySelector<HTMLInputElement>('#knowledge-query, #home-query');
const initialSearchFragment =
    input?.id === 'knowledge-query' && window.location.hash === '#search' ? captureInitialFragment() : '';
const homeResponse = document.querySelector<HTMLElement>('.home-search-response');
const results = document.querySelector<HTMLOListElement>('#search-results');
const status = document.querySelector<HTMLElement>('#search-status');

const inlineSearchData = document.querySelector<HTMLScriptElement>('#search-data')?.textContent;
let documents: SearchDocument[] | undefined = inlineSearchData ? parseSearchDocuments(inlineSearchData) : undefined;
let loadingDocuments: Promise<SearchDocument[]> | undefined;

function loadDocuments(): Promise<SearchDocument[]> {
    if (documents) {
        return Promise.resolve(documents);
    }
    const local = document.querySelector<HTMLScriptElement>('#search-data')?.textContent;
    if (local) {
        documents = parseSearchDocuments(local);
        return Promise.resolve(documents);
    }
    loadingDocuments ??= fetch('/search-index.json', { credentials: 'same-origin' })
        .then(async (response) => {
            if (!response.ok) {
                throw new Error(`Search index request failed with ${response.status}`);
            }
            const loaded = parseSearchDocuments(await response.text());
            documents = loaded;
            return loaded;
        })
        .catch((error: unknown) => {
            loadingDocuments = undefined;
            throw error;
        });
    return loadingDocuments;
}

function renderSearch(): void {
    if (!input || !results || !status) {
        return;
    }
    const query = input.value.trim();
    const hasQuery = Boolean(normalize(query));
    if (homeResponse) {
        homeResponse.hidden = !hasQuery;
    }
    if (!hasQuery) {
        results.hidden = true;
        results.replaceChildren();
        status.textContent = 'Search the complete guide.';
        return;
    }

    if (!documents) {
        results.hidden = true;
        results.replaceChildren();
        status.textContent = 'Loading the search index.';
        void loadDocuments().then(
            () => {
                if (!homeResponse || !homeResponse.hidden) {
                    renderSearch();
                }
            },
            (error: unknown) => {
                console.error('[NeonHades2] search index failed to load', error);
                if (!homeResponse || !homeResponse.hidden) {
                    status.textContent = 'The search index did not load. Reload the page to try again.';
                }
            }
        );
        return;
    }

    const matches = rankSearch(documents, query, homeResponse ? 5 : 18);
    const items = matches.map(renderSearchResult);
    if (homeResponse) {
        results.replaceChildren(...items);
    } else {
        const groups = Map.groupBy(items, (_item, index) => matches[index].typeLabel);
        results.replaceChildren(
            ...[...groups].map(([category, groupItems]) => {
                const group = document.createElement('li');
                group.className = 'search-result-group';
                const heading = document.createElement('h3');
                heading.textContent = category;
                const list = document.createElement('ol');
                list.append(...groupItems);
                group.append(heading, list);
                return group;
            })
        );
    }
    results.hidden = false;
    status.textContent = matches.length
        ? `Showing the closest matches for "${query}".`
        : 'No result. Try a shorter official name, familiar term, or system.';
}

if (input) {
    input.value = new URLSearchParams(window.location.search).get('q') ?? '';
}
renderSearch();
input?.addEventListener('input', () => {
    if (homeResponse) {
        renderSearch();
        return;
    }
    const url = new URL(window.location.href);
    if (input.value.trim()) {
        url.searchParams.set('q', input.value.trim());
    } else {
        url.searchParams.delete('q');
    }
    window.history.replaceState(window.history.state, '', url);
    renderSearch();
});

input?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && homeResponse) {
        homeResponse.hidden = true;
    }
    if (event.key === 'ArrowDown' && !results?.hidden) {
        event.preventDefault();
        results?.querySelector<HTMLAnchorElement>('a')?.focus();
    }
});
input?.addEventListener('focus', () => {
    void loadDocuments().catch(() => undefined);
    if (homeResponse && input.value.trim()) {
        renderSearch();
    }
});

const focusSearchFromHash = (scroll = true): void => {
    let requestedByShortcut = false;
    try {
        requestedByShortcut = window.sessionStorage.getItem('neodes2-focus-search') === 'true';
        window.sessionStorage.removeItem('neodes2-focus-search');
    } catch {
        /* Search remains usable when browser storage is blocked. */
    }
    if (window.location.hash !== '#search' && !requestedByShortcut && !(!scroll && initialSearchFragment)) {
        return;
    }

    input?.focus({ preventScroll: true });
    if (scroll) {
        queueFragmentScroll('#search');
    }
};
focusSearchFromHash(!initialSearchFragment);
restoreInitialFragment(initialSearchFragment);
window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
        focusSearchFromHash();
    }
});
window.addEventListener('hashchange', () => focusSearchFromHash());
