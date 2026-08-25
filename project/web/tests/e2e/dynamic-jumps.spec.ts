import { expect, test, type Locator } from '@playwright/test';

const expectLanded = async (target: Locator): Promise<void> => {
    await expect
        .poll(async () =>
            target.evaluate((element) => {
                const top = element.getBoundingClientRect().top;
                const root = getComputedStyle(document.documentElement);
                const stickyTop = Number.parseFloat(root.getPropertyValue('--sticky-top')) || 0;
                const toolbar = Number.parseFloat(root.getPropertyValue('--toolbar-h')) || 0;
                const inset = Math.max(
                    Number.parseFloat(getComputedStyle(element).scrollMarginTop) || 0,
                    stickyTop + 16
                );
                const atPageEnd = scrollY >= document.documentElement.scrollHeight - innerHeight - 1;
                return {
                    clearsToolbar: top >= stickyTop + toolbar + 12,
                    aligned: Math.abs(top - inset) <= 2 || atPageEnd,
                };
            })
        )
        .toEqual({ clearsToolbar: true, aligned: true });
};

for (const width of [390, 1440]) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
        test(`Tier jumps settle below the sticky toolbar at ${width}px with ${reducedMotion}`, async ({ page }) => {
            await page.setViewportSize({ width, height: 1000 });
            await page.emulateMedia({ reducedMotion });
            await page.goto('/knowledge/tier-lists/aspects/');
            await page.evaluate(() => document.fonts.ready);
            const link = page.locator('.tier-jump a[href="#safest-tier-B"]');
            await link.evaluate((element) => element.scrollIntoView({ behavior: 'instant', block: 'center' }));
            await page.evaluate(() => {
                const record = window as Window & { furthestScrollY?: number };
                record.furthestScrollY = scrollY;
                addEventListener(
                    'scroll',
                    () => {
                        record.furthestScrollY = Math.max(record.furthestScrollY ?? 0, scrollY);
                    },
                    { passive: true }
                );
            });
            await link.click();
            await expectLanded(page.locator('#safest-tier-B'));
            // A jump that settles once never travels past its target and pulls back.
            const pullBack = await page.evaluate(
                () => ((window as Window & { furthestScrollY?: number }).furthestScrollY ?? 0) - scrollY
            );
            expect(pullBack).toBeLessThanOrEqual(2);
            await expect(page.locator('#safest-tier-B')).toHaveJSProperty('open', true);
        });
    }
}

for (const width of [390, 1440]) {
    test(`Tier fragments, repeated links, history and rapid reversal land correctly at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.goto('/knowledge/tier-lists/aspects/#strongest-tier-C');
        await expectLanded(page.locator('#strongest-tier-C'));
        await expect(page.locator('[data-tier-view-panel="strongest"] .tier-band[open]')).toHaveCount(1);
        const b = page.locator('.tier-jump a[href="#strongest-tier-B"]');
        await b.click();
        await expectLanded(page.locator('#strongest-tier-B'));
        await b.click();
        await expectLanded(page.locator('#strongest-tier-B'));
        await page.goBack();
        await expectLanded(page.locator('#strongest-tier-C'));
        await page.goForward();
        await expectLanded(page.locator('#strongest-tier-B'));
        await page.locator('.tier-jump a[href="#strongest-tier-A"]').click();
        await page.locator('.tier-jump a[href="#strongest-tier-S"]').click();
        await expectLanded(page.locator('#strongest-tier-S'));
        await expect(page.locator('[data-tier-view-panel="strongest"] .tier-band[open]')).toHaveCount(1);
    });

    test(`Build plan links, matching sections and history wait for their selected view at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.goto('/knowledge/builds/witchs-staff-aspect-of-melinoe/#setup-build');
        await expect(page.locator('[data-build-panel="setup"]')).toBeVisible();
        await page.locator('[data-build-plan-link="strongest"]').first().click();
        await expectLanded(page.locator('#strongest-breakpoints'));
        await page.locator('[data-build-panel="strongest"] nav.build-jump a[href="#strongest-hammers"]').click();
        await expectLanded(page.locator('#strongest-hammers'));
        await page.locator('[data-build-view-button="safest"]').click();
        await expectLanded(page.locator('#safest-hammers'));
        await page.goBack();
        await expectLanded(page.locator('#strongest-hammers'));
        await page.reload();
        await expectLanded(page.locator('#strongest-hammers'));
    });

    test(`Boon fragments open their group and preserve independent disclosures at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('/knowledge/boons/#poseidon');
        await expectLanded(page.locator('#poseidon'));
        await expect(page.locator('#poseidon')).toHaveJSProperty('open', true);
        await page.locator('#apollo > summary').click();
        await expect(page.locator('#apollo')).toHaveJSProperty('open', false);
        await page.evaluate(() => {
            window.location.hash = '#apollo';
        });
        await expectLanded(page.locator('#apollo'));
        await expect(page.locator('#apollo')).toHaveJSProperty('open', true);
        await expect(page.locator('#poseidon')).toHaveJSProperty('open', true);
        await page.goBack();
        await expectLanded(page.locator('#poseidon'));
        await page.goForward();
        await expectLanded(page.locator('#apollo'));
        await page.evaluate(() => {
            window.location.hash = '#poseidon';
        });
        await expectLanded(page.locator('#poseidon'));
    });

    test(`Search submission and shortcut keep the field visible above changing results at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('/');
        await page.locator('#home-query').fill('Apollo');
        await page.locator('#home-query').press('Enter');
        await expectLanded(page.locator('#search'));
        await expect(page.locator('#knowledge-query')).toBeFocused();
        await expect(page.locator('#search-results > li')).not.toHaveCount(0);
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        await page.keyboard.press('Control+k');
        await expectLanded(page.locator('#search'));
        await expect(page.locator('#knowledge-query')).toBeFocused();
    });
}

test('User scrolling cancels a pending disclosure jump instead of pulling the page back later', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    let releaseFonts!: () => void;
    const fontsReleased = new Promise<void>((resolve) => {
        releaseFonts = resolve;
    });
    await page.route('**/*.woff2', async (route) => {
        await fontsReleased;
        await route.continue();
    });
    await page.goto('/knowledge/tier-lists/aspects/', { waitUntil: 'domcontentloaded' });
    await page.locator('.tier-jump a[href="#safest-tier-B"]').click();
    await page.mouse.wheel(0, -10000);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    releaseFonts();
    await page.waitForLoadState('load');
    await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.allSettled(
            document
                .getAnimations()
                .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
                .map((animation) => animation.finished)
        );
    });
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(page.locator('#safest-tier-B')).toHaveJSProperty('open', true);
});

test('A jump chosen while fonts load supersedes the initial fragment', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 1000 });
    let releaseFonts!: () => void;
    const fontsReleased = new Promise<void>((resolve) => {
        releaseFonts = resolve;
    });
    await page.route('**/*.woff2', async (route) => {
        await fontsReleased;
        await route.continue();
    });
    await page.goto('/knowledge/tier-lists/aspects/#safest-tier-B', { waitUntil: 'domcontentloaded' });
    await page.locator('.tier-jump a[href="#safest-tier-A"]').click();
    releaseFonts();
    await page.waitForLoadState('load');
    await expectLanded(page.locator('#safest-tier-A'));
    await expect(page).toHaveURL(/#safest-tier-A$/);
});
