import { expect, test, type Locator, type Page } from '@playwright/test';

const expectNoHorizontalOverflow = async (page: Page): Promise<void> => {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
};

const expectLoaded = async (image: Locator): Promise<void> => {
    await expect(image).toBeVisible();
    await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0))
        .toBe(true);
};

/* Lazy images inside the first viewport must have painted before a screenshot is compared. */
const expectViewportImagesLoaded = async (page: Page): Promise<void> => {
    await expect
        .poll(() =>
            page.evaluate(async () => {
                const viewportImages = [...document.images].filter((image) => {
                    const box = image.getBoundingClientRect();
                    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight;
                });
                if (!viewportImages.every((image) => image.complete && image.naturalWidth > 0)) return false;
                await Promise.allSettled(viewportImages.map((image) => image.decode()));
                await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                return true;
            })
        )
        .toBe(true);
};

test('knowledge controls and artwork retain their bounds on a wide screen', async ({ page }) => {
    await page.setViewportSize({ width: 2264, height: 1300 });
    await page.goto('/knowledge/');
    await page.keyboard.press('Control+k');
    await expect(page.locator('#knowledge-query')).toBeFocused();
    await expect(page.locator('#knowledge-query')).toHaveCSS('outline-style', 'none');
    await expect(page.locator('.search-line')).toHaveCSS('outline-style', 'solid');
    await expect(page.locator('.search-line kbd')).toHaveCSS('white-space', 'nowrap');
    const geometry = await page.evaluate(() => {
        const bridge = document.querySelector('.knowledge-beginner-bridge');
        const copy = bridge?.querySelector('div');
        const button = bridge?.querySelector('a');
        const artwork = document.querySelector('.knowledge-starts .subject-art');
        const link = artwork?.closest('a');
        if (!bridge || !copy || !button || !artwork || !link) throw new Error('Knowledge layout is incomplete.');
        return {
            inset: copy.getBoundingClientRect().left - bridge.getBoundingClientRect().left,
            buttonText: button.textContent?.trim(),
            color: getComputedStyle(button).color,
            background: getComputedStyle(button).backgroundColor,
            artHeight: artwork.getBoundingClientRect().height,
            linkHeight: link.getBoundingClientRect().height,
        };
    });
    expect(geometry.inset).toBeGreaterThanOrEqual(24);
    expect(geometry.buttonText).toBeTruthy();
    expect(geometry.color).toBe('rgb(238, 233, 218)');
    expect(geometry.background).toBe('rgb(27, 43, 39)');
    expect(geometry.artHeight).toBeLessThanOrEqual(geometry.linkHeight);
    await expectNoHorizontalOverflow(page);
});

test('aspect comparison exposes all four learning demands inside its rows', async ({ page }) => {
    await page.setViewportSize({ width: 3840, height: 2160 });
    await page.goto('/knowledge/builds/');
    const comparison = page.locator('.weapon-comparison').first();
    await comparison.locator(':scope > summary').click();
    await expect(comparison).toHaveJSProperty('open', true);
    await expect(comparison.locator('.aspect-learning-demand')).toHaveCount(4);
    const bounds = await comparison.locator('.aspect-learning-demand').evaluateAll((labels) =>
        labels.map((label) => {
            const row = label.closest('a')?.getBoundingClientRect();
            const box = label.getBoundingClientRect();
            if (!row) throw new Error('Learning demand has no comparison link');
            return box.width > 0 && box.height > 0 && box.left >= row.left && box.right <= row.right;
        })
    );
    expect(bounds).toEqual([true, true, true, true]);
});

test('ambient particles respond to the live reduced-motion preference', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/knowledge/');
    const motes = page.locator('.world-atmosphere-particles > span');
    await expect(motes).toHaveCount(36);
    const particles = motes.first();
    await expect(particles).toHaveCSS('animation-name', 'world-mote-rise');
    const start = await particles.evaluate((element) => element.getAnimations()[0]?.currentTime);
    await expect.poll(() => particles.evaluate((element) => element.getAnimations()[0]?.currentTime)).not.toBe(start);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(particles).toHaveCSS('animation-name', 'none');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('record identity sits left of the desktop backdrop and stays readable on phones', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/knowledge/records/boons/apollo/');
    const title = page.locator('.record-title-block');
    const art = page.locator('.record-hero .backdrop-figure');
    await expectLoaded(art.locator('img').first());
    const titleBox = await title.boundingBox();
    const artBox = await art.boundingBox();
    const heroBox = await page.locator('.record-hero').boundingBox();
    if (!titleBox || !artBox || !heroBox) throw new Error('Record header is not visible.');
    expect(titleBox.x).toBeLessThan(artBox.x);
    const headingRight = await title.locator('h1').evaluate((heading) => {
        const range = document.createRange();
        range.selectNodeContents(heading);
        return range.getBoundingClientRect().right;
    });
    expect(headingRight).toBeLessThan(artBox.x + artBox.width / 2);
    expect(artBox.width).toBeGreaterThan(300);
    expect(titleBox.y).toBeGreaterThanOrEqual(heroBox.y);
    expect(heroBox.height).toBeLessThan(640);
    await expectNoHorizontalOverflow(page);

    await page.setViewportSize({ width: 390, height: 844 });
    const phoneTitle = await title.locator('h1').boundingBox();
    const phoneArt = await art.boundingBox();
    if (!phoneTitle || !phoneArt) throw new Error('Phone record header is not visible.');
    expect(phoneTitle.x).toBeGreaterThanOrEqual(12);
    expect(phoneTitle.x + phoneTitle.width).toBeLessThanOrEqual(390 - 12);
    expect(phoneArt.width).toBeLessThanOrEqual(390);
    expect(phoneArt.height).toBeLessThan(320);
    await expectNoHorizontalOverflow(page);
});

test('phone home visual holds its heading and art at the responsive default scale', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Know what to do next in Hades II.', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expectLoaded(page.locator('.home-scene-hecate'));
    await expectViewportImagesLoaded(page);
    await expectNoHorizontalOverflow(page);
    await expect(page).toHaveScreenshot('home-phone-390.png', {
        animations: 'disabled',
        caret: 'hide',
        scale: 'css',
    });
});

test('desktop builds visual holds its heading and workbench art at the responsive default scale', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/knowledge/builds/');

    await expect(page.getByRole('heading', { name: 'Hades II Weapon Builds', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expectLoaded(page.locator('.builds-workshop-art img'));
    await expectViewportImagesLoaded(page);
    await expectNoHorizontalOverflow(page);
    await expect(page).toHaveScreenshot('builds-desktop-1440.png', {
        animations: 'disabled',
        caret: 'hide',
        scale: 'css',
    });
});

test('4K first-night visual holds its heading and route art at the responsive default scale', async ({ page }) => {
    await page.setViewportSize({ width: 3840, height: 2160 });
    await page.goto('/guide/the-first-night/');

    await expect(page.getByRole('heading', { name: 'The first night' })).toBeVisible();
    await expectLoaded(page.locator('.backdrop-scene img'));
    await page.evaluate(() => document.fonts.ready);
    await expect
        .poll(() => page.evaluate(() => Number.parseFloat(getComputedStyle(document.body).fontSize)))
        .toBeGreaterThanOrEqual(30);
    await expectViewportImagesLoaded(page);
    await expectNoHorizontalOverflow(page);
    await expect(page).toHaveScreenshot('first-night-4k-3840.png', {
        animations: 'disabled',
        caret: 'hide',
        scale: 'css',
        timeout: 25_000,
    });
});

for (const width of [320, 360, 390, 430, 560, 620, 768, 1024, 1100, 1101, 1440, 2048, 3446]) {
    test(`Redesigned page families have no horizontal overflow at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        for (const route of [
            '/',
            '/guide/',
            '/guide/the-first-night/',
            '/knowledge/',
            '/knowledge/boons/',
            '/knowledge/enemies/',
            '/knowledge/resources/',
            '/knowledge/builds/',
            '/knowledge/builds/argent-skull-aspect-of-persephone/',
            '/knowledge/tier-lists/aspects/',
            '/knowledge/records/boons/apollo/',
        ]) {
            await page.goto(route);
            await page.evaluate(() => document.fonts.ready);
            await expectNoHorizontalOverflow(page);
        }
    });
}
