import { expect, test } from '@playwright/test';

test('reveal sections stay at full opacity on first paint and after scrolling', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1440, height: 900 });

    const measureOpacityZero = async () =>
        page.evaluate(() => {
            const revealNodes = [...document.querySelectorAll<HTMLElement>('.reveal, [data-reveal]')].filter(
                (el) => el.getClientRects().length > 0
            );
            const hiddenReveals = revealNodes.filter((el) => Number.parseFloat(getComputedStyle(el).opacity) < 0.99);
            return { totalReveals: revealNodes.length, hiddenRevealCount: hiddenReveals.length };
        });

    for (const route of ['/', '/guide/', '/knowledge/builds/', '/knowledge/builds/sister-blades-aspect-of-melinoe/']) {
        await page.goto(route);
        await page.evaluate(() => document.fonts.ready);

        const initial = await measureOpacityZero();
        expect(initial.totalReveals, `${route} should render reveal sections`).toBeGreaterThan(0);
        expect(initial.hiddenRevealCount, `${route} must not trap reveal sections at opacity 0 on load`).toBe(0);

        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        const afterScroll = await measureOpacityZero();
        expect(afterScroll.hiddenRevealCount, `${route} must keep reveal sections visible after scrolling`).toBe(0);
    }
});

test('search loads /search-index.json lazily on interaction and answers queries cleanly', async ({ page }) => {
    const searchIndexRequests: string[] = [];
    page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/search-index.json') {
            searchIndexRequests.push(request.url());
        }
    });

    await page.goto('/');
    await expect(page.locator('#search-data')).toHaveCount(0);
    expect(searchIndexRequests).toHaveLength(0);

    const input = page.locator('#home-query');
    await input.fill('Apollo');
    await expect(page.locator('#search-results a').first()).toContainText('Apollo');
    expect(searchIndexRequests).toHaveLength(1);

    await page.goto('/guide/');
    await page.keyboard.press('Control+k');
    const paletteInput = page.locator('.palette-input input');
    await expect(paletteInput).toBeFocused();
    await paletteInput.fill('Nova Strike');
    await expect(page.locator('.palette-results a').first()).toContainText('Nova Strike');
});

test('builds run tracker persists checked Boons across reload and resets cleanly', async ({ page }) => {
    await page.goto('/knowledge/builds/sister-blades-aspect-of-melinoe/');

    const panel = page.locator('[data-build-panel="strongest"]');
    const tracker = panel.locator('[data-run-tracker]');
    const slots = tracker.locator('[data-run-tracker-slot]');
    const status = tracker.locator('[data-run-tracker-status]');
    const reset = tracker.locator('[data-run-tracker-reset]');

    await expect(slots).toHaveCount(5);
    await expect(status).toHaveText('0 of 5 secured');
    await expect(reset).toBeDisabled();

    await slots.nth(0).click();
    await slots.nth(1).click();
    await expect(slots.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(slots.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(status).toHaveText('2 of 5 secured');
    await expect(reset).toBeEnabled();
    await expect(panel.locator('.boon-priority-overview li[data-slot-secured="true"]')).toHaveCount(2);

    await page.reload();
    await expect(slots.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(slots.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(status).toHaveText('2 of 5 secured');

    for (let i = 2; i < 5; i += 1) {
        await slots.nth(i).click();
    }
    await expect(status).toHaveText('5 of 5 secured');
    await expect(tracker).toHaveAttribute('data-tracker-complete', 'true');

    await reset.click();
    await expect(status).toHaveText('0 of 5 secured');
    await expect(reset).toBeDisabled();
    await expect(tracker).not.toHaveAttribute('data-tracker-complete');

    await page.reload();
    await expect(status).toHaveText('0 of 5 secured');
    await expect(panel.locator('.boon-priority-overview li[data-slot-secured="true"]')).toHaveCount(0);
});

test('duo boon synergy pair finder filters single gods, narrows to a pair, and clears cleanly', async ({ page }) => {
    await page.goto('/knowledge/boons/');

    const finder = page.locator('[data-duo-finder]');
    const apollo = finder.locator('[data-synergy-god="apollo"]');
    const aphrodite = finder.locator('[data-synergy-god="aphrodite"]');
    const status = finder.locator('[data-duo-status]');
    const results = finder.locator('[data-duo-results]');
    const visibleCards = finder.locator('[data-duo-card]:visible');
    const clear = finder.locator('[data-duo-clear]');

    await expect(results).toBeHidden();
    await expect(clear).toBeHidden();

    await apollo.click();
    await expect(apollo).toHaveAttribute('aria-pressed', 'true');
    await expect(results).toBeVisible();
    await expect(clear).toBeVisible();
    const singleGodCount = await visibleCards.count();
    expect(singleGodCount).toBeGreaterThan(1);
    await expect(status).toContainText('Apollo');

    await aphrodite.click();
    await expect(aphrodite).toHaveAttribute('aria-pressed', 'true');
    await expect(visibleCards).toHaveCount(1);
    await expect(status).toHaveText('Showing 1 Duo Boon for Apollo and Aphrodite.');

    await clear.click();
    await expect(results).toBeHidden();
    await expect(clear).toBeHidden();
    await expect(apollo).toHaveAttribute('aria-pressed', 'false');
    await expect(aphrodite).toHaveAttribute('aria-pressed', 'false');
});

test('walkthrough chapter check-off completes the chapter seal and advances guide index progress', async ({ page }) => {
    await page.goto('/guide/before-the-first-night/');

    const checklist = page.locator('[data-guide-checklist]');
    const checks = checklist.locator('[data-progress-check]');
    const seal = checklist.locator('[data-checklist-seal]');
    const total = await checks.count();
    expect(total).toBeGreaterThan(0);

    await expect(seal).toBeHidden();
    for (let i = 0; i < total; i += 1) {
        await checks.nth(i).check();
    }

    await expect(checklist.locator('[data-complete-count]')).toHaveText(String(total));
    await expect(seal).toBeVisible();
    await expect(checklist).toHaveClass(/is-complete/);

    await page.goto('/guide/');
    const chapter1 = page.locator('[data-chapter-card][data-chapter-id="before-the-first-night"]');
    const chapter2 = page.locator('[data-chapter-card][data-chapter-id="the-first-night"]');
    const firstMilestone = page.locator('#begin');

    await expect(chapter1).toHaveAttribute('data-progress', 'complete');
    await expect(chapter1.locator('[data-chapter-state]')).toHaveText('Complete');
    await expect(firstMilestone.locator('[data-milestone-progress]')).toHaveText('1 of 2 complete');
    await expect(chapter2).toHaveAttribute('data-resume-target', 'true');
});
