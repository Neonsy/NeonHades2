import { startCollectionArtwork } from './collections/artwork-runtime';
import { startCollectionFilter } from './collections/filter-runtime';
import { startCollectionRecordIndexes } from './collections/record-index-virtualizer';
import { startCollectionTableSort } from './collections/table-sort-runtime';
import { startDivineAccordions } from './exclusive-details-runtime';

type Cleanup = () => void;

const startIsolated = <T>(label: string, start: () => T, fallback: T): T => {
    try {
        return start();
    } catch (error) {
        console.error(`[NeonHades2] ${label} failed`, error);
        return fallback;
    }
};

export const startCollectionRuntime = (root: ParentNode = document): void => {
    const recordIndexes = startIsolated('collection record index', () => startCollectionRecordIndexes(root), []);
    const cleanups: Cleanup[] = [
        startIsolated(
            'collection artwork',
            () => startCollectionArtwork(root),
            () => undefined
        ),
        startIsolated(
            'collection filter',
            () => startCollectionFilter(root, recordIndexes),
            () => undefined
        ),
        startIsolated(
            'collection table sort',
            () => startCollectionTableSort(root),
            () => undefined
        ),
        startIsolated('divine accordions', startDivineAccordions, () => undefined),
    ];
    const placePeek = (event: Event): void => {
        if (!(event.target instanceof Element)) return;
        const needs = event.target.closest<HTMLElement>('.needs');
        const peek = needs?.querySelector<HTMLElement>('.peek');
        if (!needs || !peek) return;
        const templateId = peek.dataset.peekTemplate;
        if (templateId) {
            const template = document.getElementById(templateId);
            if (template instanceof HTMLTemplateElement) peek.replaceChildren(template.content.cloneNode(true));
            delete peek.dataset.peekTemplate;
        }
        if (event.target.closest('.peek')) return;
        const fontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
        const gap = fontSize * 0.5;
        const trigger = needs.getBoundingClientRect();
        const scrollTop = peek.scrollTop;
        peek.style.removeProperty('max-height');
        const below = window.innerHeight - trigger.bottom - gap - fontSize;
        const toolbar = root.querySelector<HTMLElement>('.toolbar')?.getBoundingClientRect();
        const summary = needs.closest('details')?.querySelector<HTMLElement>(':scope > .sticky-head');
        const heading = summary?.getBoundingClientRect();
        const toolbarBottom = toolbar && toolbar.bottom > 0 && toolbar.bottom < window.innerHeight ? toolbar.bottom : 0;
        const topBoundary =
            heading && heading.top <= toolbarBottom + 2 && heading.bottom > toolbarBottom
                ? heading.bottom
                : toolbarBottom;
        const above = trigger.top - gap - fontSize - topBoundary;
        const height = peek.getBoundingClientRect().height;
        const useAbove = below < height && above > below;
        peek.classList.toggle('peek-above', useAbove);
        peek.style.maxHeight = `${Math.max(0, Math.min(height, useAbove ? above : below)) / fontSize}rem`;
        peek.scrollTop = scrollTop;
    };
    root.addEventListener('pointerover', placePeek);
    root.addEventListener('focusin', placePeek);
    const preserveQueryOnPeekDismiss = (event: Event): void => {
        if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') return;
        if (
            [...root.querySelectorAll<HTMLElement>('.needs:hover > .peek, .needs:focus-within > .peek')].some(
                (peek) => getComputedStyle(peek).display !== 'none'
            )
        )
            event.preventDefault();
    };
    // The shell dismisses the peek. Keep a focused search field from also clearing its query.
    root.addEventListener('keydown', preserveQueryOnPeekDismiss, true);
    cleanups.push(() => {
        root.removeEventListener('pointerover', placePeek);
        root.removeEventListener('focusin', placePeek);
        root.removeEventListener('keydown', preserveQueryOnPeekDismiss, true);
    });
    const onRowClick = (event: Event): void => {
        if (!(event.target instanceof Element)) return;
        if (event.target.closest('.needs')) {
            event.preventDefault();
            event.target
                .closest('.needs')
                ?.querySelector<HTMLButtonElement>('.needs-trigger')
                ?.focus({ preventScroll: true });
            return;
        }
        const row = event.target.closest<HTMLElement>('tr[data-href]');
        if (!row || event.target.closest('a, button, input, select')) return;
        if (
            event instanceof MouseEvent &&
            (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        )
            return;
        if (row.dataset.href) window.location.assign(row.dataset.href);
    };
    root.addEventListener('click', onRowClick);
    cleanups.push(() => root.removeEventListener('click', onRowClick));

    window.addEventListener(
        'pagehide',
        () => {
            cleanups.forEach((cleanup) => cleanup());
            recordIndexes.forEach((index) => index.disable());
        },
        { once: true }
    );
};
