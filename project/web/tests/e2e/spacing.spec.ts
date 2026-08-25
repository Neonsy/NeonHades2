import { expect, test, type Locator, type Page } from '@playwright/test';

const expectReadableHeading = async (page: Page, width: number): Promise<void> => {
    const bounds = await page.locator('main h1').evaluate(async (heading) => {
        await document.fonts.ready;
        const range = document.createRange();
        range.selectNodeContents(heading);
        const lines = [...range.getClientRects()].map((rect) => ({ left: rect.left, right: rect.right }));
        const splitWords: string[] = [];
        const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            for (const match of (node.textContent ?? '').matchAll(/\p{L}+/gu)) {
                range.setStart(node, match.index);
                range.setEnd(node, match.index + match[0].length);
                if (range.getClientRects().length > 1) splitWords.push(match[0]);
            }
        }
        return { lines, splitWords };
    });
    expect(bounds.lines.length).toBeGreaterThan(0);
    for (const line of bounds.lines) {
        expect(line.left, `${page.url()} at ${width}px: Heading left edge`).toBeGreaterThanOrEqual(12);
        expect(line.right, `${page.url()} at ${width}px: Heading right edge`).toBeLessThanOrEqual(width - 12);
    }
    expect(bounds.splitWords).toEqual([]);
};

const expectInsetRows = async (rows: Locator): Promise<void> => {
    expect(await rows.count()).toBeGreaterThan(0);
    const bounds = await rows.evaluateAll((links) =>
        links.map((link) => {
            const owner = link.getBoundingClientRect();
            const cells = link.matches('tr') ? [...link.children] : [link];
            const children = cells
                .flatMap((cell) =>
                    [...cell.childNodes].flatMap((child) => {
                        if (child instanceof Element) return [child.getBoundingClientRect()];
                        if (!child.textContent?.trim()) return [];
                        const range = document.createRange();
                        range.selectNodeContents(child);
                        return [...range.getClientRects()];
                    })
                )
                .filter((box) => box.width > 0 && box.height > 0);
            if (children.length === 0) throw new Error(`Row on ${location.pathname} has no rendered content`);
            const identity = link.querySelector('.collection-row-identity, .thumb');
            const art = identity?.querySelector(':scope > .subject-art')?.getBoundingClientRect();
            const copy = identity?.lastElementChild?.getBoundingClientRect();
            return {
                page: location.pathname,
                record: link.querySelector('.row-link')?.textContent?.trim(),
                left: Math.min(...children.map((box) => box.left)) - owner.left,
                right: owner.right - Math.max(...children.map((box) => box.right)),
                artGap: art && copy ? Math.max(copy.left - art.right, copy.top - art.bottom) : null,
            };
        })
    );
    expect(bounds.length).toBeGreaterThan(0);
    for (const bound of bounds) {
        expect(bound.left, JSON.stringify(bound)).toBeGreaterThanOrEqual(12);
        expect(bound.right, JSON.stringify(bound)).toBeGreaterThanOrEqual(12);
        if (bound.artGap !== null) expect(bound.artGap).toBeGreaterThanOrEqual(8);
    }
};

for (const width of [320, 390, 430, 560, 620, 768, 1024, 1440, 2048, 3446]) {
    test(`Boon disclosures retain insets and separate artwork from copy at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('/knowledge/boons/');
        const groups = page.locator('.divine-house');
        await expect(groups).toHaveCount(12);
        for (const group of await groups.all()) {
            await expect(group).toHaveJSProperty('open', true);
            await expectInsetRows(group.locator('table.grid tbody > tr:has(.row-link)'));
        }
        await expectInsetRows(page.locator('.boon-eligibility-guide article'));
    });
}

for (const width of [320, 390, 430, 768, 1440]) {
    test(`Collection rows keep their content inside both edges at ${width}px`, async ({ page }) => {
        test.slow();
        await page.setViewportSize({ width, height: 1000 });
        for (const section of [
            'achievements',
            'arcana',
            'enemies',
            'familiars',
            'hammers',
            'hexes',
            'incantations',
            'keepsakes',
            'oath',
            'prophecies',
            'regions',
            'relationships',
            'resources',
        ]) {
            await page.goto(`/knowledge/${section}/`);
            const rows = page.locator('table.grid tbody > tr:has(.row-link)');
            await rows.first().scrollIntoViewIfNeeded();
            await expectInsetRows(rows);
            const narrowRows = await rows.evaluateAll((items) =>
                items.flatMap((row) => {
                    const table = row.closest('table')?.getBoundingClientRect();
                    const box = row.getBoundingClientRect();
                    if (table && box.width >= table.width - 1) return [];
                    return [`${location.pathname} ${row.querySelector('.row-link')?.textContent?.trim()}`];
                })
            );
            expect(narrowRows).toEqual([]);
            if (width === 1440) {
                const columns = await page.locator('table.collection-rows').evaluateAll((tables: HTMLTableElement[]) =>
                    tables.flatMap((table) => {
                        const head = table.tHead?.rows[0];
                        const row = table.tBodies[0]?.querySelector('tr');
                        if (!head || !row || head.getBoundingClientRect().height === 0) return [];
                        return [
                            [...head.cells].map((cell, index) => {
                                const body = row.children[index]?.getBoundingClientRect();
                                const header = cell.getBoundingClientRect();
                                return body
                                    ? Math.abs(header.left - body.left) + Math.abs(header.right - body.right)
                                    : Number.POSITIVE_INFINITY;
                            }),
                        ];
                    })
                );
                expect(columns.length, `${section} has no measured table at ${width}px`).toBeGreaterThan(0);
                for (const offsets of columns)
                    for (const offset of offsets)
                        expect(offset, `${section} header and row columns`).toBeLessThanOrEqual(1);
            }
        }
    });
}

const collectionSections = [
    'achievements',
    'arcana',
    'boons',
    'enemies',
    'familiars',
    'hammers',
    'hexes',
    'incantations',
    'keepsakes',
    'oath',
    'prophecies',
    'regions',
    'relationships',
    'resources',
    'story',
    'weapons',
];

for (const width of [320, 360, 390]) {
    test(`Collection headings retain the phone reading rail after final fonts load at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        for (const section of collectionSections) {
            await page.goto(`/knowledge/${section}/`);
            await expectReadableHeading(page, width);
        }
    });
}

test('Guide chapter headings retain the phone reading rail after final fonts load', async ({ page }) => {
    const chapters = [
        'complete-loadout',
        'exhaustive-completion',
        'first-permanent-choices',
        'first-return',
        'productive-night-loop',
        'relationship-cleanup',
    ];

    for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const chapter of chapters) {
            await page.goto(`/guide/${chapter}/`);
            await expectReadableHeading(page, width);
        }
    }
});

test('Resource tables stack without widening their headings or sort controls', async ({ page }) => {
    for (const width of [320, 390, 768, 1024]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('/knowledge/resources/');
        const bounds = await page.locator('.economy-reference > details, .sort-control-field').evaluateAll((elements) =>
            elements.map((element) => {
                const box = element.getBoundingClientRect();
                return { left: box.left, right: box.right };
            })
        );
        expect(bounds.length).toBeGreaterThan(0);
        for (const box of bounds) {
            expect(box.left).toBeGreaterThanOrEqual(12);
            expect(box.right).toBeLessThanOrEqual(width - 12);
        }
        const table = page.locator('[data-group="gathering-tools"] table.grid');
        await expect(table.locator('tbody > tr')).toHaveCount(4);
        expect(await table.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
});

test('Long aspect titles and their introduction stay within the phone reading rail', async ({ page }) => {
    for (const width of [320, 390, 430, 620]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('/knowledge/builds/argent-skull-aspect-of-persephone/');
        const bounds = await page
            .locator('.pagehead.with-plate h1, .pagehead.with-plate .lead')
            .evaluateAll((elements) =>
                elements.map((element) => {
                    const range = document.createRange();
                    range.selectNodeContents(element);
                    return range.getBoundingClientRect().right;
                })
            );
        expect(bounds).toHaveLength(2);
        for (const right of bounds) expect(right).toBeLessThanOrEqual(width - 12);
    }
});

test('Progression values never wrap between digits on phones', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/knowledge/builds/black-coat-aspect-of-shiva/');
    const values = await page.locator('.progression-effects dd').evaluateAll((elements) =>
        elements.flatMap((element) => {
            const node = element.firstChild;
            if (!node || !/^\s*\d+(?:\.\d+)?\s*$/.test(node.textContent ?? '')) return [];
            const range = document.createRange();
            range.selectNode(node);
            return [range.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(element).lineHeight)];
        })
    );
    expect(values.length).toBeGreaterThan(0);
    for (const lines of values) expect(lines).toBeLessThanOrEqual(1);
});
