import { expect, test } from '@playwright/test';

test('compact navigation exposes expandable sections and the footer repository link', async ({ page }) => {
    for (const viewport of [
        { width: 320, height: 568 },
        { width: 390, height: 844 },
        { width: 844, height: 390 },
    ]) {
        await page.setViewportSize(viewport);
        await page.goto('/');
        await page.locator('.world-menu-toggle').click();
        const navigation = page.locator('.world-primary-nav');
        await expect(navigation.locator('.spine-sec')).toHaveCount(4);
        await expect(navigation).toHaveJSProperty('inert', false);
        const section = navigation.locator('[data-spine-group="guide"]');
        const expand = section.locator('.sec-toggle');
        await expect(expand).toHaveAttribute('aria-expanded', 'false');
        await expand.click();
        await expect(expand).toHaveAttribute('aria-expanded', 'true');
        await expect(section.locator('ul')).toBeVisible();
        await section.getByRole('link', { name: /Begin well/ }).click();
        await expect(page).toHaveURL(/\/guide\/#begin$/);
        await expect(page.locator('.world-menu-toggle')).toHaveAttribute('aria-expanded', 'false');
        await expect(navigation).toHaveJSProperty('inert', true);
        const repository = page.locator('.world-footer-repository');
        await expect(repository).toHaveAttribute('href', 'https://github.com/Neonsy/NeonHades2');
        await expect(repository).toHaveAttribute('target', '_blank');
        await expect(repository).toHaveAttribute('rel', /noopener/);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/knowledge/');
    await expect(page.locator('.world-header')).toBeHidden();
    await expect(page.locator('[data-spine]')).toBeVisible();
    await expect(page.locator('#world-primary-navigation')).toHaveJSProperty('inert', false);
    await expect(page.locator('.spine-repository')).toHaveAttribute('href', 'https://github.com/Neonsy/NeonHades2');
    await expect(page.locator('.world-footer-repository')).toHaveAttribute(
        'href',
        'https://github.com/Neonsy/NeonHades2'
    );
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test(`mobile menu strokes stay centered with ${reducedMotion} motion`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        for (const viewport of [
            { width: 320, height: 568 },
            { width: 390, height: 844 },
            { width: 430, height: 932 },
            { width: 768, height: 1024 },
            { width: 844, height: 390 },
            { width: 1100, height: 768 },
        ]) {
            await page.setViewportSize(viewport);
            await page.goto('/');
            await page.evaluate(() => document.fonts.ready);
            await expect(
                page.locator('.world-wordmark strong').evaluate((label) => label.scrollWidth <= label.clientWidth)
            ).resolves.toBe(true);
            const toggle = page.locator('.world-menu-toggle');
            await expect(toggle.locator('.world-menu-icon > span')).toHaveCount(3);
            const strokeCenters = () =>
                toggle.evaluate((button) => {
                    const box = button.getBoundingClientRect();
                    return [...button.querySelectorAll('.world-menu-icon > span')].map((stroke) => {
                        const bounds = stroke.getBoundingClientRect();
                        return {
                            x: bounds.x + bounds.width / 2 - (box.x + box.width / 2),
                            y: bounds.y + bounds.height / 2 - (box.y + box.height / 2),
                        };
                    });
                });

            const closed = await strokeCenters();
            for (const center of closed) expect(Math.abs(center.x)).toBeLessThan(1);
            expect(Math.abs(closed[1].y)).toBeLessThan(1);
            const strokeHeight = await toggle
                .locator('.world-menu-icon > span')
                .first()
                .evaluate((stroke) => stroke.getBoundingClientRect().height);
            expect(closed[1].y - closed[0].y).toBeGreaterThan(strokeHeight);
            expect(closed[2].y - closed[1].y).toBeGreaterThan(strokeHeight);
            expect(Math.abs(closed[2].y + closed[0].y)).toBeLessThan(1);

            await toggle.click();
            await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            await expect
                .poll(() =>
                    page.locator('.world-primary-nav').evaluate((navigation) => {
                        const box = navigation.getBoundingClientRect();
                        return Math.max(Math.abs(box.left), Math.abs(box.right - window.innerWidth));
                    })
                )
                .toBeLessThan(1);
            await expect
                .poll(async () => {
                    const centers = await strokeCenters();
                    return Math.max(...[centers[0], centers[2]].flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]));
                })
                .toBeLessThan(1);
            await toggle.click();
            await expect(toggle).toHaveAttribute('aria-expanded', 'false');
            await expect(page.locator('html')).not.toHaveClass(/has-navigation-open/);
        }
    });
}

test('mobile navigation closes on Escape and returns focus to its toggle', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    const toggle = page.locator('.world-menu-toggle');
    const navigation = page.locator('#world-primary-navigation');
    const firstNavigationLink = navigation.locator('a').first();

    await expect(toggle).toHaveAttribute('aria-label', 'Open navigation');
    await expect(navigation).toHaveJSProperty('inert', true);
    await toggle.click();

    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(navigation).toHaveAttribute('aria-hidden', 'false');
    await expect(navigation).toHaveJSProperty('inert', false);
    await expect(firstNavigationLink).toBeFocused();
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot('navigation-phone-390.png', {
        animations: 'disabled',
        caret: 'hide',
        scale: 'css',
    });

    await page.keyboard.press('Escape');

    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(navigation).toHaveAttribute('aria-hidden', 'true');
    await expect(navigation).toHaveJSProperty('inert', true);
    await expect(toggle).toBeFocused();
});
