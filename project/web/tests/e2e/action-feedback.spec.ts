import { expect, test, type Locator } from '@playwright/test';
import sharp from 'sharp';

const changedPixels = async (before: Buffer, after: Buffer): Promise<number> => {
    const a = await sharp(before).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const b = await sharp(after).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(b.info).toEqual(a.info);
    let changed = 0;
    for (let i = 0; i < a.data.length; i += 4) {
        const difference =
            Math.abs(a.data[i] - b.data[i]) +
            Math.abs(a.data[i + 1] - b.data[i + 1]) +
            Math.abs(a.data[i + 2] - b.data[i + 2]);
        if (difference >= 30) changed++;
    }
    return changed / (a.info.width * a.info.height);
};

const prepare = async (target: Locator): Promise<void> => {
    await target.evaluate((element) => element.scrollIntoView({ behavior: 'instant', block: 'center' }));
};

const cases = [
    { name: 'header search', route: '/', selector: '.world-search' },
    { name: 'footer brand', route: '/', selector: '.world-footer-mark' },
    {
        name: 'selected ranking button',
        route: '/knowledge/tier-lists/aspects/',
        selector: '.tier-view-toggle button[aria-pressed="true"]',
    },
    { name: 'tier disclosure', route: '/knowledge/tier-lists/aspects/', selector: '.tier-band > summary' },
    { name: 'god disclosure', route: '/knowledge/boons/', selector: '.divine-house > summary' },
    {
        name: 'inline record link',
        route: '/guide/the-first-night/',
        selector: '.night-opening-detail .record-link--inline',
    },
    {
        name: 'selected build tab',
        route: '/knowledge/builds/argent-skull-aspect-of-hel/',
        selector: '[data-build-view-button="setup"]',
    },
    { name: 'aspect card', route: '/knowledge/builds/', selector: '.aspect-card' },
    { name: 'checklist label', route: '/guide/the-first-night/', selector: '.guide-checklist label' },
    { name: 'resource sort', route: '/knowledge/resources/', selector: 'select' },
    { name: 'search result', route: '/knowledge/?q=Apollo#search', selector: '.search-results a' },
    { name: 'home search result', route: '/?q=Apollo', selector: '.search-results a' },
    {
        name: 'aspect ranking record',
        route: '/knowledge/tier-lists/aspects/',
        selector: '.tier-entry-record-link',
    },
    { name: 'home route', route: '/', selector: '.home-route' },
    { name: 'knowledge start', route: '/knowledge/', selector: '.knowledge-starts a' },
    {
        name: 'Crossroads text navigation',
        route: '/knowledge/records/regions/the-crossroads/',
        selector: '.crossroads-knowledge nav a',
    },
    { name: 'record quick link', route: '/knowledge/records/familiars/frinos/', selector: '.record-quick-facts > a' },
    {
        name: 'condition disclosure',
        route: '/knowledge/records/incantations/greatest-gift-of-gaia/',
        selector: '.condition-set > summary',
    },
];

const decorations = async (target: Locator): Promise<string[]> =>
    target.evaluate((element) =>
        [element, ...element.querySelectorAll('*')].map((node) => {
            const style = getComputedStyle(node);
            return `${style.textDecorationLine} ${style.textDecorationThickness}`;
        })
    );

for (const width of [390, 1440]) {
    for (const item of cases) {
        test(`${item.name} has visible, stationary hover feedback at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 1000 });
            await page.goto(item.route);
            await page.evaluate(() => document.fonts.ready);
            const target = page.locator(item.selector).first();
            await expect(target).toBeVisible();
            if (item.name === 'aspect ranking record') {
                const band = page.locator('.tier-band').first();
                if (!(await band.evaluate((element) => (element as HTMLDetailsElement).open)))
                    await band.locator(':scope > summary').click();
            }
            await prepare(target);
            await page.mouse.move(0, 999);
            const box = await target.boundingBox();
            const before = await target.screenshot();
            const originalDecorations = await decorations(target);
            await target.hover();
            const after = await target.screenshot();
            expect(await changedPixels(before, after)).toBeGreaterThan(0.005);
            expect(await target.boundingBox()).toEqual(box);
            expect(await decorations(target)).toEqual(originalDecorations);
            await page.mouse.move(0, 999);
            expect(await changedPixels(before, await target.screenshot())).toBeLessThan(0.005);
        });
    }
}

for (const width of [390, 1440, 3446]) {
    test(`Ranking links have default padding and god group chips filter and restore rows at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('/knowledge/tier-lists/aspects/');
        const link = page.locator('.tier-entry-record-link').filter({ hasText: 'Aspect of Charon' }).first();
        const band = link.locator('xpath=ancestor::details[1]');
        if (!(await band.evaluate((element) => (element as HTMLDetailsElement).open)))
            await band.locator(':scope > summary').click();
        await prepare(link);
        const padding = await link.evaluate((element) => {
            const style = getComputedStyle(element);
            return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat);
        });
        expect(Math.min(...padding)).toBeGreaterThanOrEqual(12);
        const box = await link.boundingBox();
        await link.hover();
        expect(await link.boundingBox()).toEqual(box);
        expect((await decorations(link)).every((decoration) => !decoration.includes('underline'))).toBe(true);
        await page.goto('/knowledge/boons/');
        const chips = page.locator('.collection-group-controls [data-group-filter]');
        await expect(chips).toHaveCount(12);
        const apollo = chips.filter({ hasText: 'Apollo' });
        const total = await page.locator('[data-record-row]:visible').count();
        expect(total).toBeGreaterThan(200);
        await apollo.click();
        await expect(apollo).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('[data-record-group]:visible')).toHaveCount(1);
        await expect(page.locator('#apollo')).toBeVisible();
        await expect(page.locator('[data-record-row]:visible')).toHaveCount(23);
        await apollo.click();
        await expect(apollo).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('[data-record-row]:visible')).toHaveCount(total);
    });
}

test('Existing record underlines respond without a background or a second underline', async ({ page }) => {
    await page.goto('/guide/the-first-night/');
    const link = page.locator('.night-opening-detail .record-link--inline').filter({ hasText: 'Nova Strike' });
    await prepare(link);
    await page.mouse.move(0, 999);
    const originalDecorations = await decorations(link);
    const background = await link.evaluate((element) => getComputedStyle(element).backgroundColor);
    const color = await link.evaluate((element) => getComputedStyle(element).textDecorationColor);
    await link.hover();
    expect(await decorations(link)).toEqual(originalDecorations);
    // Filtering the flex link breaks the inherited underline's paint in Chromium.
    await expect(link).toHaveCSS('filter', 'none');
    expect(await link.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(background);
    expect(await link.evaluate((element) => getComputedStyle(element).textDecorationColor)).not.toBe(color);
    await page.mouse.down();
    await expect(link).toHaveCSS('filter', 'none');
    expect(await link.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(background);
    await page.mouse.move(0, 0);
    await page.mouse.up();
});

test.describe('Touch feedback', () => {
    test.use({ viewport: { width: 390, height: 1000 }, isMobile: true, hasTouch: true });

    test('Scrolling cancels touch feedback without toggling the disclosure', async ({ page, context }) => {
        await page.goto('/knowledge/boons/');
        const target = page.locator('.divine-house > summary').first();
        await prepare(target);
        const box = await target.boundingBox();
        if (!box) throw new Error('Missing disclosure');
        const cdp = await context.newCDPSession(page);
        const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await expect(target).toHaveAttribute('data-action-pressed', '');
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: point.x, y: point.y - 60 }],
        });
        await expect(target).not.toHaveAttribute('data-action-pressed');
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
        await expect(page.locator('.divine-house').first()).toHaveJSProperty('open', true);
        await expect(page.locator('[data-action-pressed]')).toHaveCount(0);
    });

    test('Touch feedback preserves repeated disclosure and menu taps', async ({ page }) => {
        await page.goto('/knowledge/boons/');
        const target = page.locator('.divine-house > summary').first();
        await target.tap();
        await expect(page.locator('.divine-house').first()).toHaveJSProperty('open', false);
        await expect(page.locator('[data-action-pressed]')).toHaveCount(0);
        await target.tap();
        await expect(page.locator('.divine-house').first()).toHaveJSProperty('open', true);
        const menu = page.locator('.world-menu-toggle');
        await menu.tap();
        await expect(menu).toHaveAttribute('aria-expanded', 'true');
        await menu.tap();
        await expect(menu).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('[data-action-pressed]')).toHaveCount(0);
    });

    for (const item of [cases[0], cases[2], cases[4], cases[5], cases[6], cases[8]]) {
        test(`${item.name} paints a press without leaving a hover state after cancellation`, async ({
            page,
            context,
        }) => {
            await page.goto(item.route);
            await page.evaluate(() => document.fonts.ready);
            expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
            const target = page.locator(item.selector).first();
            await prepare(target);
            const box = await target.boundingBox();
            if (!box) throw new Error('Missing touch target');
            const before = await target.screenshot();
            const cdp = await context.newCDPSession(page);
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchStart',
                touchPoints: [{ x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 100) }],
            });
            await expect(target).toHaveAttribute('data-action-pressed', '');
            expect(await changedPixels(before, await target.screenshot())).toBeGreaterThan(0.005);
            expect(await target.boundingBox()).toEqual(box);
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
            await expect(target).not.toHaveAttribute('data-action-pressed');
            expect(await changedPixels(before, await target.screenshot())).toBeLessThan(0.005);
            await cdp.detach();
        });
    }
});

test('Disabled checklist controls do not advertise an available action', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('neodes2-guide-progress', '{invalid'));
    await page.goto('/guide/the-first-night/');
    const target = page.locator('.guide-checklist label').first();
    await expect(target.locator('input')).toBeDisabled();
    await prepare(target);
    await page.mouse.move(0, 999);
    const before = await target.screenshot();
    await target.hover();
    expect(await changedPixels(before, await target.screenshot())).toBeLessThan(0.005);
    const reset = page.locator('[data-reset-progress]');
    await prepare(reset);
    await page.mouse.move(0, 999);
    const resetBefore = await reset.screenshot();
    await reset.hover();
    expect(await changedPixels(resetBefore, await reset.screenshot())).toBeGreaterThan(0.005);
    await reset.click();
    await expect(target.locator('input')).toBeEnabled();
});
