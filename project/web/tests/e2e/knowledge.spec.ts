import { expect, test } from '@playwright/test';

test('knowledge search finds Apollo and reports a no-result query', async ({ page }) => {
    await page.goto('/knowledge/');

    const search = page.locator('#knowledge-query');
    const results = page.locator('#search-results');
    const status = page.locator('#search-status');

    await search.fill('Apollo');
    await expect(results).toBeVisible();
    await expect(results).toContainText('Apollo');
    await expect(status).toContainText('Showing the closest matches for "Apollo".');

    await search.fill('no such Hades II guide answer');
    await expect(results.locator('li')).toHaveCount(0);
    await expect(status).toHaveText('No result. Try a shorter official name, familiar term, or system.');
});

test('home search sends its query to knowledge and renders the matching result', async ({ page }) => {
    await page.goto('/');

    await page.locator('#home-query').fill('Apollo');
    await Promise.all([
        page.waitForURL(/\/knowledge\/\?q=Apollo#search$/),
        page.getByRole('button', { name: 'Search' }).click(),
    ]);

    await expect(page.locator('#knowledge-query')).toHaveValue('Apollo');
    await expect(page.locator('#search-results')).toContainText('Apollo');
});

test('collection filtering hides non-matches and restores the complete index when cleared', async ({ page }) => {
    await page.goto('/knowledge/weapons/');

    const filter = page.locator('#collection-filter');
    const rows = page.locator('[data-record-row]');
    const totalRows = await rows.count();

    expect(totalRows).toBeGreaterThan(1);

    await filter.fill('staff');
    const visibleRows = page.locator('[data-record-row]:visible');
    expect(totalRows).toBe(30);
    await expect(visibleRows).toHaveCount(5);
    await expect(visibleRows.locator('.row-link')).toContainText([
        "Witch's Staff",
        'Aspect of Anubis',
        'Aspect of Circe',
        'Aspect of Melinoë',
        'Aspect of Momus',
    ]);

    await filter.fill('');
    await expect(page.locator('[data-record-row]:visible')).toHaveCount(totalRows);
});

test('filtering a large collection keeps every row in the crawlable DOM and restores all rows when cleared', async ({
    page,
}) => {
    await page.goto('/knowledge/enemies/');

    const filter = page.locator('#collection-filter');
    await expect(page.locator('[data-virtual-record-index]')).toHaveCount(0);
    await expect(page.locator('[data-record-group]')).toHaveCount(9);
    await expect(page.locator('[data-record-row]')).toHaveCount(98);
    await expect(page.locator('[data-record-row]:visible')).toHaveCount(98);

    const aetosGroup = page.locator('#group-rift-of-thessaly');
    await expect(aetosGroup.locator('[data-record-row]')).toHaveCount(21);

    await filter.fill('Aetos');
    await expect(page.locator('[data-record-row]:visible')).toHaveCount(1);
    await expect(page.locator('[data-record-row]:visible .row-link')).toHaveText('Aetos');
    await expect(page.locator('[data-record-row]')).toHaveCount(98);

    await filter.fill('');
    await expect(page.locator('[data-record-row]')).toHaveCount(98);
    await expect(page.locator('[data-record-row]:visible')).toHaveCount(98);
});

test.describe('mobile large collections', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test('keyboard focus traverses every row in a large collection without virtualization', async ({ page }) => {
        await page.goto('/knowledge/enemies/');

        const filter = page.locator('#collection-filter');
        const group = page
            .locator('[data-record-group]')
            .filter({ has: page.getByRole('heading', { name: 'Erebus', exact: true }) });
        const rows = group.locator('[data-record-row]');

        await expect(page.locator('[data-virtual-record-index]')).toHaveCount(0);
        await expect(rows).toHaveCount(21);
        await group.locator(':scope > summary').focus();
        await page.keyboard.press('Tab');
        await expect(rows.first().locator('.row-link')).toBeFocused();

        const beforeBoundary = rows.nth(12).locator('.row-link');
        const afterBoundary = rows.nth(13).locator('.row-link');
        await beforeBoundary.focus();
        await page.keyboard.press('Tab');
        await expect(afterBoundary).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(beforeBoundary).toBeFocused();

        await expect(page.locator('[data-record-row]')).toHaveCount(98);
        const hrefs = await page
            .locator('[data-record-row] .row-link')
            .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
        expect(new Set(hrefs).size).toBe(98);

        await filter.fill('Bronzebeak');
        await expect(rows.filter({ hasText: 'Bronzebeak' })).toBeVisible();
        await filter.fill('');
        await expect(page.locator('[data-record-row]:visible')).toHaveCount(98);
    });

    test('a pointer activates a visible record in a large collection', async ({ page }) => {
        await page.goto('/knowledge/enemies/');

        const autoSeeker = page
            .locator('#group-rift-of-thessaly [data-record-row]')
            .filter({ hasText: 'Auto-Seeker' })
            .locator('.row-link');

        await autoSeeker.scrollIntoViewIfNeeded();
        await Promise.all([page.waitForURL('/knowledge/records/enemies/auto-seeker/'), autoSeeker.tap()]);
    });
});
