import { queueFragmentScroll } from './view-fragment-navigation';
import { parseSearchDocuments, rankSearch, renderSearchResult, type SearchDocument } from './search-core';

/*
 * Shell behaviour shared by every page: sticky offsets, reading progress, spine groups, the search palette, motes,
 * settle motion on scroll, pointer parallax, and the rail contents spy. Page scripts can dispatch `shell:refresh` on
 * document after they show, hide, or re-point content so the spy, progress thread, and toolbar height follow.
 */

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const root = document.documentElement;

const startIsolated = (label: string, start: () => void): void => {
    try {
        start();
    } catch (error) {
        console.error(`[NeonHades2] ${label} failed`, error);
    }
};

const onRefresh = (listener: () => void): void => document.addEventListener('shell:refresh', listener);

const revealWithin = (container: HTMLElement, element: HTMLElement): void => {
    const offset = element.getBoundingClientRect().top - container.getBoundingClientRect().top;
    if (offset < 0 || offset > container.clientHeight * 0.8) {
        container.scrollTop += offset - container.clientHeight / 3;
    }
};

/* --sticky-top follows the visible top bar, --toolbar-h the first visible page toolbar. */
const startStickyOffsets = (): void => {
    const header = document.querySelector<HTMLElement>('.world-header');
    const measureHeader = (): void => {
        const visible = header !== null && getComputedStyle(header).display !== 'none';
        root.style.setProperty('--sticky-top', `${visible && header ? header.offsetHeight : 0}px`);
    };
    let toolbarObserver: ResizeObserver | undefined;
    const measureToolbar = (): void => {
        const toolbar = [...document.querySelectorAll<HTMLElement>('.toolbar')].find(
            (candidate) => candidate.getClientRects().length > 0
        );
        root.style.setProperty('--toolbar-h', `${toolbar?.offsetHeight ?? 0}px`);
        toolbarObserver?.disconnect();
        if (toolbar) {
            toolbarObserver = new ResizeObserver(() =>
                root.style.setProperty('--toolbar-h', `${toolbar.offsetHeight}px`)
            );
            toolbarObserver.observe(toolbar);
        }
    };

    measureHeader();
    measureToolbar();
    if (header) new ResizeObserver(measureHeader).observe(header);
    window.matchMedia('(max-width: 1100px)').addEventListener('change', () => {
        measureHeader();
        measureToolbar();
    });
    onRefresh(measureToolbar);
};

/* --scroll-progress drives the lunar reading thread on spine pages. */
const startScrollProgress = (): void => {
    if (root.dataset.shell !== 'spine') return;
    let frame = 0;
    const update = (): void => {
        frame = 0;
        const maxScroll = root.scrollHeight - window.innerHeight;
        const progress = maxScroll > 0 ? Math.min(Math.max(window.scrollY / maxScroll, 0), 1) : 0;
        root.style.setProperty('--scroll-progress', progress.toFixed(4));
    };
    const schedule = (): void => {
        if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    onRefresh(schedule);
};

/* Spine groups open and close. The current group starts open and the current link scrolls into view. */
const startSpine = (): void => {
    const spine = document.querySelector<HTMLElement>('[data-spine]');
    if (!spine) return;
    spine.addEventListener('click', (event) => {
        const toggle = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.sec-toggle') : null;
        const list = toggle ? document.getElementById(toggle.getAttribute('aria-controls') ?? '') : null;
        if (!toggle || !list) return;
        const open = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', String(open));
        list.hidden = !open;
        toggle.closest('.spine-sec')?.classList.toggle('is-open', open);
    });
    const current = spine.querySelector<HTMLElement>('ul:not([hidden]) a[aria-current]');
    if (current && spine.scrollHeight > spine.clientHeight) revealWithin(spine, current);
};

/* Search palette over the existing search index. Ctrl K on the knowledge hub focuses its own search field. */
const startPalette = (): void => {
    let palette: HTMLElement | undefined;
    let input: HTMLInputElement | undefined;
    let results: HTMLOListElement | undefined;
    let hint: HTMLElement | undefined;
    let more: HTMLAnchorElement | undefined;
    let index: SearchDocument[] | undefined;
    let loading: Promise<SearchDocument[]> | undefined;
    let returnFocus: HTMLElement | null = null;

    const loadIndex = (): Promise<SearchDocument[]> => {
        if (index) return Promise.resolve(index);
        loading ??= (async () => {
            try {
                const response = await fetch('/search-index.json', { credentials: 'same-origin' });
                if (response.ok) {
                    const documents = parseSearchDocuments(await response.text());
                    if (documents.length > 0) return documents;
                }
            } catch {
                /* Fall back to an embedded index if present in the DOM. */
            }
            const local = document.getElementById('search-data')?.textContent;
            if (local) return parseSearchDocuments(local);
            throw new Error('Search index request failed');
        })().then(
            (documents) => {
                index = documents;
                return documents;
            },
            (error: unknown) => {
                loading = undefined;
                throw error;
            }
        );
        return loading;
    };

    const links = (): HTMLAnchorElement[] => (results ? [...results.querySelectorAll<HTMLAnchorElement>('a')] : []);

    const render = (): void => {
        if (!input || !results || !hint || !more) return;
        const query = input.value.trim();
        more.href = query ? `/knowledge/?q=${encodeURIComponent(query)}#search` : '/knowledge/#search';
        if (!query) {
            results.replaceChildren();
            hint.textContent = 'Type a name, an alias, or a question. Enter opens the first result.';
            return;
        }
        if (!index) {
            hint.textContent = 'Loading the search index.';
            return;
        }
        const matches = rankSearch(index, query, Number.POSITIVE_INFINITY);
        const shown = matches.slice(0, 12);
        results.replaceChildren(...shown.map(renderSearchResult));
        results.querySelector('li')?.classList.add('is-active');
        hint.textContent = matches.length
            ? `${matches.length.toLocaleString('en-US')} ${matches.length === 1 ? 'match' : 'matches'}. Enter opens the first.`
            : 'No result. Try a shorter official name, a familiar term, or a system.';
    };

    const close = (): void => {
        if (!palette || palette.hidden) return;
        palette.hidden = true;
        root.classList.remove('palette-open');
        returnFocus?.focus({ preventScroll: true });
        returnFocus = null;
    };

    const build = (): HTMLElement => {
        const element = document.createElement('div');
        element.className = 'palette';
        element.hidden = true;
        element.innerHTML = `<div class="palette-scrim" data-palette-close></div>
<div class="palette-box" role="dialog" aria-modal="true" aria-label="Search the guide">
    <div class="palette-input">
        <i class="ph ph-magnifying-glass" aria-hidden="true"></i>
        <input type="search" aria-label="Search the guide" placeholder="A Boon, a weapon, an Arcana Card, a chapter" autocomplete="off" spellcheck="false" enterkeyhint="go">
        <kbd aria-hidden="true">Esc</kbd>
    </div>
    <ol class="palette-results" aria-label="Results"></ol>
    <div class="palette-foot">
        <p class="palette-hint" aria-live="polite"></p>
        <a class="palette-more" href="/knowledge/#search">Open the full search</a>
    </div>
</div>`;
        document.body.append(element);
        input = element.querySelector('input') ?? undefined;
        results = element.querySelector<HTMLOListElement>('.palette-results') ?? undefined;
        hint = element.querySelector<HTMLElement>('.palette-hint') ?? undefined;
        more = element.querySelector<HTMLAnchorElement>('.palette-more') ?? undefined;

        element.addEventListener('click', (event) => {
            if (event.target instanceof Element && event.target.closest('[data-palette-close]')) close();
        });
        input?.addEventListener('input', render);
        element.addEventListener('keydown', (event) => {
            const items = links();
            const active = document.activeElement;
            const position = active instanceof HTMLAnchorElement ? items.indexOf(active) : -1;
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
            } else if (event.key === 'ArrowDown' && items.length) {
                event.preventDefault();
                items[Math.min(position + 1, items.length - 1)]?.focus();
            } else if (event.key === 'ArrowUp' && position >= 0) {
                event.preventDefault();
                if (position === 0) input?.focus();
                else items[position - 1]?.focus();
            } else if (event.key === 'Enter' && active === input && items[0]) {
                event.preventDefault();
                window.location.assign(items[0].href);
            } else if (event.key === 'Tab') {
                const focusable: HTMLElement[] = [input, ...items, more].filter(
                    (item): item is HTMLInputElement | HTMLAnchorElement => item !== undefined
                );
                const current = active instanceof HTMLElement ? focusable.indexOf(active) : -1;
                event.preventDefault();
                const next = event.shiftKey
                    ? (current - 1 + focusable.length) % focusable.length
                    : (current + 1) % focusable.length;
                focusable[next]?.focus();
            }
        });
        results?.addEventListener('focusin', (event) => {
            for (const item of results?.querySelectorAll('li') ?? []) item.classList.remove('is-active');
            if (event.target instanceof Element) event.target.closest('li')?.classList.add('is-active');
        });
        return element;
    };

    const open = (): void => {
        document.dispatchEvent(new Event('shell:close-navigation'));
        palette ??= build();
        if (!palette.hidden) return;
        returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        palette.hidden = false;
        root.classList.add('palette-open');
        if (input) {
            input.value = '';
            input.focus();
        }
        render();
        loadIndex().then(render, (error: unknown) => {
            console.error('[NeonHades2] search index failed to load', error);
            if (hint) hint.textContent = 'The search index did not load. Open the full search instead.';
        });
    };

    document.addEventListener('click', (event) => {
        const trigger = event.target instanceof Element ? event.target.closest('[data-open-search]') : null;
        if (!trigger || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        open();
    });
    const warm = (event: Event): void => {
        if (event.target instanceof Element && event.target.closest('[data-open-search]'))
            void loadIndex().catch(() => undefined);
    };
    document.addEventListener('pointerover', warm, { passive: true });
    document.addEventListener('focusin', warm);

    document.addEventListener('keydown', (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'k') return;
        event.preventDefault();
        if (palette && !palette.hidden) {
            close();
            return;
        }
        const inline = document.querySelector<HTMLInputElement>('#knowledge-query');
        if (inline && inline.getClientRects().length > 0) {
            inline.focus({ preventScroll: true });
            queueFragmentScroll('#search');
            return;
        }
        open();
    });
};

/* Motes drift upward in the particle layer. None are made under reduced motion. */
const startMotes = (): void => {
    const atmosphere = document.querySelector<HTMLElement>('[data-world-atmosphere]');
    const layer = atmosphere?.querySelector<HTMLElement>('.world-atmosphere-particles');
    if (!atmosphere || !layer) return;
    const populate = (): void => {
        if (reducedMotion.matches || layer.childElementCount > 0) return;
        const motes = Array.from({ length: 36 }, (_, position) => {
            const mote = document.createElement('span');
            const size = 0.09 + Math.random() * 0.16;
            mote.style.cssText = [
                `left:${(Math.random() * 100).toFixed(1)}%`,
                `top:${(55 + Math.random() * 55).toFixed(1)}%`,
                `width:${size.toFixed(3)}rem`,
                `height:${size.toFixed(3)}rem`,
                `animation-duration:${(24 + Math.random() * 28).toFixed(1)}s`,
                `animation-delay:${(-Math.random() * 50).toFixed(1)}s`,
                `--mote-opacity:${(0.25 + Math.random() * 0.5).toFixed(2)}`,
            ].join(';');
            if (position % 6 === 5) mote.className = 'lunar';
            else if (position % 3 === 0) mote.className = 'warm';
            return mote;
        });
        layer.replaceChildren(...motes);
    };
    const pause = (): void => {
        atmosphere.toggleAttribute('data-paused', document.hidden);
    };
    populate();
    pause();
    reducedMotion.addEventListener('change', populate);
    document.addEventListener('visibilitychange', pause);
};

/* Elements marked .reveal or data-reveal settle in when they first enter the viewport. */
const startReveal = (): void => {
    if (!('IntersectionObserver' in window)) return;
    const observed = new WeakSet<Element>();
    const observer = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                entry.target.classList.add('in');
                observer.unobserve(entry.target);
            }
        },
        { rootMargin: '0px 0px -6% 0px' }
    );
    const scan = (): void => {
        const targets = [...document.querySelectorAll<HTMLElement>('.reveal, [data-reveal]')].filter(
            (target) => !observed.has(target) && !target.classList.contains('in')
        );
        if (reducedMotion.matches) {
            for (const target of targets) target.classList.add('in');
            return;
        }
        for (const target of targets) {
            observed.add(target);
            if (target.getBoundingClientRect().top < window.innerHeight * 0.94) target.classList.add('in');
            else observer.observe(target);
        }
        root.classList.add('can-reveal');
    };
    scan();
    onRefresh(scan);
    reducedMotion.addEventListener('change', () => {
        if (!reducedMotion.matches) return;
        for (const target of document.querySelectorAll('.reveal, [data-reveal]')) target.classList.add('in');
        root.classList.remove('can-reveal');
    });
};

/* Artwork marked data-parallax follows the pointer by its depth in pixels (default 14). */
const startParallax = (): void => {
    const elements = [...document.querySelectorAll<HTMLElement>('[data-parallax]')];
    if (elements.length === 0) return;
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let frame = 0;
    const enabled = (): boolean => finePointer.matches && !reducedMotion.matches;
    const paint = (): void => {
        currentX += (targetX - currentX) * 0.08;
        currentY += (targetY - currentY) * 0.08;
        for (const element of elements) {
            const depth = Number.parseFloat(element.dataset.parallax ?? '') || 14;
            element.style.translate = `${(-currentX * depth).toFixed(2)}px ${(-currentY * depth).toFixed(2)}px`;
        }
        const settled = Math.abs(targetX - currentX) < 0.001 && Math.abs(targetY - currentY) < 0.001;
        frame = settled ? 0 : window.requestAnimationFrame(paint);
    };
    window.addEventListener(
        'pointermove',
        (event) => {
            if (!enabled() || event.pointerType !== 'mouse') return;
            targetX = event.clientX / window.innerWidth - 0.5;
            targetY = event.clientY / window.innerHeight - 0.5;
            if (!frame) frame = window.requestAnimationFrame(paint);
        },
        { passive: true }
    );
    const reset = (): void => {
        if (enabled()) return;
        window.cancelAnimationFrame(frame);
        frame = 0;
        targetX = targetY = currentX = currentY = 0;
        for (const element of elements) element.style.translate = '';
    };
    reducedMotion.addEventListener('change', reset);
    finePointer.addEventListener('change', reset);
};

/* The rail contents list marks the section the reader is in. */
const startContentsSpy = (): void => {
    if (!('IntersectionObserver' in window)) return;
    let observer: IntersectionObserver | undefined;
    let links: HTMLAnchorElement[] = [];
    /* The lower edge of the band the observer watches, from its -72% bottom margin. */
    const bandBottom = (): number => window.innerHeight * 0.28;
    const targetOf = (link: HTMLAnchorElement): HTMLElement | null =>
        document.getElementById(decodeURIComponent(link.hash.slice(1)));
    const mark = (link: HTMLAnchorElement | undefined): void => {
        if (!link) return;
        for (const other of links) {
            other.classList.toggle('is-active', other === link);
            if (other === link) other.setAttribute('aria-current', 'location');
            else other.removeAttribute('aria-current');
        }
    };
    const bind = (): void => {
        observer?.disconnect();
        links = [...document.querySelectorAll<HTMLAnchorElement>('.rail-toc a[href^="#"]')].filter(
            (link) => link.getClientRects().length > 0
        );
        if (links.length === 0) return;
        const byId = new Map<string, HTMLAnchorElement>();
        for (const link of links) {
            const id = decodeURIComponent(link.hash.slice(1));
            if (id) byId.set(id, link);
        }
        observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) if (entry.isIntersecting) mark(byId.get(entry.target.id));
            },
            { rootMargin: '-18% 0px -72% 0px' }
        );
        for (const id of byId.keys()) {
            const target = document.getElementById(id);
            if (target) observer.observe(target);
        }
    };
    /*
     * A clicked entry is marked when the jump to its section ends, never before, so the list keeps step with the page.
     * Sections passed on the way mark through the band. Reader input cancels the pending mark.
     */
    let arriving: HTMLAnchorElement | undefined;
    document.addEventListener('click', (event) => {
        const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('.rail-toc a') : null;
        if (link && links.includes(link)) arriving = link;
    });
    window.addEventListener('scrollend', () => {
        const top = arriving && links.includes(arriving) ? targetOf(arriving)?.getClientRects()[0]?.top : undefined;
        if (top === undefined) {
            arriving = undefined;
            return;
        }
        const atEnd = window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 1;
        if (atEnd || (top >= -1 && top <= bandBottom())) {
            mark(arriving);
            arriving = undefined;
        }
    });
    for (const type of ['wheel', 'touchstart', 'keydown'] as const) {
        window.addEventListener(type, () => (arriving = undefined), { capture: true, passive: true });
    }
    /* Above the first section nothing intersects the band, so the first entry is marked explicitly. */
    window.addEventListener(
        'scroll',
        () => {
            if (window.scrollY < 8 && links.length > 0) mark(links[0]);
        },
        { passive: true }
    );
    /* A list shown by a refresh is marked at once, so it never paints with a stale or missing entry. */
    const markCurrent = (): void => {
        mark(
            links.reduce<HTMLAnchorElement | undefined>((current, link) => {
                const top = targetOf(link)?.getClientRects()[0]?.top;
                return top !== undefined && top <= bandBottom() ? link : current;
            }, undefined) ?? links[0]
        );
    };
    bind();
    onRefresh(() => {
        bind();
        markCurrent();
    });
};

/* Peeks open from their anchor's right edge. When that would leave the viewport, they shift to stay inside it. */
const startPeeks = (): void => {
    const place = (needs: HTMLElement): void => {
        const peek = needs.querySelector<HTMLElement>(':scope > .peek');
        if (!peek) return;
        peek.style.left = '';
        peek.style.right = '';
        peek.style.top = '';
        peek.style.bottom = '';
        peek.style.maxHeight = '';
        requestAnimationFrame(() => {
            const rem = Number.parseFloat(getComputedStyle(root).fontSize);
            const margin = rem * 0.75;
            const anchor = needs.getBoundingClientRect();
            const width = peek.offsetWidth || Math.min(24 * rem, window.innerWidth - 2 * margin);
            const wanted = anchor.right - width;
            const left = Math.min(Math.max(wanted, margin), window.innerWidth - margin - width);
            if (Math.abs(left - wanted) >= 1) {
                peek.style.right = 'auto';
                peek.style.left = `${left - anchor.left}px`;
            }
            /* Open upwards when the space below is short and there is more room above; clamp the height either way. */
            const gap = rem * 0.5;
            const below = window.innerHeight - anchor.bottom - gap - margin;
            const above = anchor.top - gap - margin;
            const height = peek.offsetHeight;
            const upwards = height > below && above > below;
            if (upwards) {
                peek.style.top = 'auto';
                peek.style.bottom = `${anchor.height + gap}px`;
            }
            const room = upwards ? above : below;
            if (height > room) peek.style.maxHeight = `${Math.max(room, 6 * rem)}px`;
        });
    };
    const fromEvent = (event: Event): void => {
        const needs = event.target instanceof Element ? event.target.closest<HTMLElement>('.needs') : null;
        if (needs) place(needs);
    };
    document.addEventListener('pointerover', fromEvent);
    document.addEventListener('focusin', fromEvent);
    /* Escape hides the open peek until the pointer leaves or focus moves, so hover content is dismissible. */
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        for (const needs of document.querySelectorAll<HTMLElement>('.needs:hover, .needs:focus-within')) {
            needs.classList.add('is-dismissed');
        }
    });
    const release = (event: Event): void => {
        const needs = event.target instanceof Element ? event.target.closest<HTMLElement>('.needs') : null;
        needs?.classList.remove('is-dismissed');
    };
    document.addEventListener('pointerleave', release, true);
    document.addEventListener('focusout', release);
};

export const startShellRuntime = (): void => {
    startIsolated('sticky offsets', startStickyOffsets);
    startIsolated('scroll progress', startScrollProgress);
    startIsolated('spine', startSpine);
    startIsolated('search palette', startPalette);
    startIsolated('motes', startMotes);
    startIsolated('reveal', startReveal);
    startIsolated('parallax', startParallax);
    startIsolated('contents spy', startContentsSpy);
    startIsolated('peeks', startPeeks);
};
