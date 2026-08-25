import type { VirtualRecordIndex } from './record-index-virtualizer';

const normalize = (value: string): string =>
    value
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase()
        .trim();

export const startCollectionFilter = (root: ParentNode, virtualIndexes: VirtualRecordIndex[]): (() => void) => {
    const filter = root.querySelector<HTMLInputElement>('#collection-filter');
    if (!filter) {
        return () => undefined;
    }
    const groups = [...root.querySelectorAll<HTMLDetailsElement>('[data-record-group]')];
    const kindButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-kind-filter]')];
    const groupButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-group-filter]')];
    const elementButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-element-filter]')];
    const clearButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-clear-filters]')];
    const status = root.querySelector<HTMLElement>('#collection-status');
    let kind = 'all';
    let selectedGroup = '';
    let selectedElement = '';
    let filtering = false;
    const originalOpen = new Map(groups.map((group) => [group, group.open]));
    const rowElements = (row: HTMLElement): string[] =>
        (row.dataset.elements || '')
            .split(' ')
            .map((value) => value.trim())
            .filter(Boolean);
    const apply = (revealAll = false): void => {
        const query = normalize(filter.value);
        const active = Boolean(query || selectedGroup || selectedElement || kind !== 'all');
        if (active && !filtering) {
            groups.forEach((group) => originalOpen.set(group, group.open));
        }
        // Restore the complete source before inspecting rows, including records outside the virtual window.
        virtualIndexes.forEach((index) => index.disable());
        const rows = [...root.querySelectorAll<HTMLElement>('[data-record-row]')];
        const matchesQuery = (row: HTMLElement): boolean =>
            !query || normalize(row.dataset.filter || '').includes(query);
        const matchesKind = (row: HTMLElement, targetKind = kind): boolean =>
            targetKind === 'all' || row.dataset.kind === targetKind;
        const matchesGroup = (row: HTMLElement, targetGroup = selectedGroup): boolean =>
            !targetGroup || row.closest<HTMLElement>('[data-record-group]')?.dataset.group === targetGroup;
        const matchesElement = (row: HTMLElement, targetElement = selectedElement): boolean =>
            !targetElement || rowElements(row).includes(targetElement);
        let matched = 0;
        rows.forEach((row) => {
            const matches = matchesQuery(row) && matchesKind(row) && matchesGroup(row) && matchesElement(row);
            row.hidden = !matches;
            if (!matches) {
                return;
            }
            matched++;
            row.style.removeProperty('opacity');
            row.style.removeProperty('transform');
            row.style.removeProperty('translate');
            row.style.removeProperty('rotate');
            row.style.removeProperty('scale');
            row.style.removeProperty('visibility');
        });
        groups.forEach((group) => {
            const visible = [...group.querySelectorAll<HTMLElement>('[data-record-row]')].filter((row) => !row.hidden);
            group.hidden = visible.length === 0;
            if ((active || revealAll) && visible.length) {
                group.open = true;
            } else if (filtering && !active) {
                group.open = originalOpen.get(group) ?? true;
            }
            const count = group.querySelector<HTMLElement>('[data-group-count]');
            if (count) {
                count.dataset.totalCount ??= count.textContent ?? '';
                count.textContent = active ? `${visible.length} matches` : count.dataset.totalCount;
            }
        });
        const kindCandidates = rows.filter((row) => matchesQuery(row) && matchesGroup(row) && matchesElement(row));
        for (const button of kindButtons) {
            const buttonKind = button.dataset.kindFilter || 'all';
            button.setAttribute('aria-pressed', String(buttonKind === kind));
            const count = button.querySelector('.count');
            if (count) {
                count.textContent = String(kindCandidates.filter((row) => matchesKind(row, buttonKind)).length);
            }
        }
        const groupCandidates = rows.filter((row) => matchesQuery(row) && matchesKind(row) && matchesElement(row));
        for (const button of groupButtons) {
            const buttonGroup = button.dataset.groupFilter || '';
            button.setAttribute('aria-pressed', String(buttonGroup === selectedGroup));
            const count = button.querySelector('.count');
            if (count) {
                count.textContent = String(groupCandidates.filter((row) => matchesGroup(row, buttonGroup)).length);
            }
        }
        const elementCandidates = rows.filter((row) => matchesQuery(row) && matchesKind(row) && matchesGroup(row));
        for (const button of elementButtons) {
            const buttonElement = button.dataset.elementFilter || '';
            button.setAttribute('aria-pressed', String(buttonElement === selectedElement));
            const count = button.querySelector('.count');
            if (count) {
                count.textContent = String(
                    elementCandidates.filter((row) => matchesElement(row, buttonElement)).length
                );
            }
        }
        for (const button of clearButtons) {
            button.hidden = !active;
        }
        if (status) {
            status.textContent = !active
                ? ''
                : matched
                  ? `Showing ${matched} of ${rows.length} rows`
                  : `No matches${query ? ` for ${filter.value.trim()}` : ''}`;
        }
        filtering = active;
        // Explicit filtering keeps the complete matched set available for keyboard traversal. Clearing it
        // returns open groups to their virtual window.
        if (!active) {
            virtualIndexes.forEach((index) => index.enable());
        }
        document.dispatchEvent(new Event('balanced-grid:change'));
        document.dispatchEvent(new Event('shell:refresh'));
    };
    const removers: Array<() => void> = [];
    const listen = (element: HTMLElement, event: string, callback: () => void): void => {
        element.addEventListener(event, callback);
        removers.push(() => element.removeEventListener(event, callback));
    };
    listen(filter, 'input', () => apply());
    kindButtons.forEach((button) =>
        listen(button, 'click', () => {
            kind = button.dataset.kindFilter || 'all';
            apply(true);
        })
    );
    groupButtons.forEach((button) =>
        listen(button, 'click', () => {
            selectedGroup = selectedGroup === button.dataset.groupFilter ? '' : button.dataset.groupFilter || '';
            apply();
        })
    );
    elementButtons.forEach((button) =>
        listen(button, 'click', () => {
            selectedElement =
                selectedElement === button.dataset.elementFilter ? '' : button.dataset.elementFilter || '';
            apply();
        })
    );
    clearButtons.forEach((button) =>
        listen(button, 'click', () => {
            filter.value = '';
            kind = 'all';
            selectedGroup = '';
            selectedElement = '';
            apply();
        })
    );
    filter.dataset.collectionReady = 'true';
    if (filter.value) {
        apply();
    }
    return () => removers.forEach((remove) => remove());
};
