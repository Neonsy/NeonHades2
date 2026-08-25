import { readFileSync, readdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

/*
 * Layout contracts that hold for any design: the root scale, token ownership, focus that never moves a target,
 * hover and boxed surfaces with their own padding, multi-column heroes on desktop, a one-row compact header,
 * rem sizing in the shared system, and the behaviour contracts of the shell runtime. It deliberately pins no
 * page-family class names and no per-family values, so page families can rename and restyle freely.
 */

const projectRoot = resolve('.');
const styleDirectory = resolve('src/styles');
const failures = [];
const fail = (message) => failures.push(message);
const display = (path) => relative(projectRoot, path).replaceAll('\\', '/');

/* ---------- Load every stylesheet reachable from the route entry points ---------- */
const stylesheets = new Map();
const loadStylesheet = (path) => {
    if (stylesheets.has(path)) return;
    const source = readFileSync(path, 'utf8');
    stylesheets.set(path, source);
    for (const match of source.matchAll(/@import\s+['"]([^'"]+\.css)['"][^;]*;/gu)) {
        if (match[1].startsWith('.')) loadStylesheet(resolve(dirname(path), match[1]));
    }
};
const routeDirectory = resolve(styleDirectory, 'routes');
for (const file of readdirSync(routeDirectory)
    .filter((name) => name.endsWith('.css'))
    .sort()) {
    loadStylesheet(resolve(routeDirectory, file));
}

/* ---------- A small CSS reader that keeps media context and source order ---------- */
const stripComments = (source) => source.replaceAll(/\/\*[\s\S]*?\*\//gu, '');

const splitTopLevel = (text, separator) => {
    const parts = [];
    let depth = 0;
    let quote = '';
    let current = '';
    for (const character of text) {
        if (quote) {
            if (character === quote) quote = '';
        } else if (character === '"' || character === "'") {
            quote = character;
        } else if (character === '(' || character === '[') {
            depth += 1;
        } else if (character === ')' || character === ']') {
            depth -= 1;
        } else if (character === separator && depth === 0) {
            parts.push(current);
            current = '';
            continue;
        }
        current += character;
    }
    parts.push(current);
    return parts.map((part) => part.trim()).filter(Boolean);
};

const parseDeclarations = (block) =>
    splitTopLevel(block, ';').flatMap((declaration) => {
        const colon = declaration.indexOf(':');
        if (colon < 0) return [];
        return [
            {
                property: declaration.slice(0, colon).trim().toLowerCase(),
                value: declaration
                    .slice(colon + 1)
                    .replace(/!important\s*$/u, '')
                    .trim(),
            },
        ];
    });

let order = 0;
const parseStylesheet = (path, source) => {
    const text = stripComments(source);
    const rules = [];
    const stack = [];
    let prelude = '';
    let quote = '';
    for (let index = 0; index < text.length; index += 1) {
        const character = text[index];
        if (quote) {
            prelude += character;
            if (character === quote) quote = '';
        } else if (character === '"' || character === "'") {
            quote = character;
            prelude += character;
        } else if (character === ';') {
            prelude = '';
        } else if (character === '}') {
            stack.pop();
            prelude = '';
        } else if (character !== '{') {
            prelude += character;
        } else {
            const head = prelude.trim();
            prelude = '';
            if (/^@(?:media|supports|layer)\b/u.test(head)) {
                stack.push(head);
                continue;
            }
            if (head.startsWith('@')) {
                let depth = 1;
                while (depth > 0 && index < text.length - 1) {
                    index += 1;
                    if (text[index] === '{') depth += 1;
                    if (text[index] === '}') depth -= 1;
                }
                continue;
            }
            const end = text.indexOf('}', index);
            const block = text.slice(index + 1, end);
            index = end;
            rules.push({
                file: path,
                order: (order += 1),
                media: stack.filter((entry) => entry.startsWith('@media')),
                supports: stack.some((entry) => entry.startsWith('@supports')),
                selectors: splitTopLevel(head, ',').map((selector) => selector.replaceAll(/\s+/gu, ' ')),
                declarations: parseDeclarations(block),
            });
        }
    }
    return rules;
};

const rules = [...stylesheets].flatMap(([path, source]) => parseStylesheet(path, source));
const declares = (rule, pattern) => rule.declarations.some(({ property }) => pattern.test(property));
const valueOf = (rule, property) =>
    rule.declarations.findLast((declaration) => declaration.property === property)?.value;

/* Evaluates the width part of a media query for one viewport width. Other features count as matching. */
const mediaMatches = (conditions, width) =>
    conditions.every((condition) => {
        if (/\bprint\b/u.test(condition) && !/\bscreen\b/u.test(condition)) return false;
        return [...condition.matchAll(/\((min|max)-width:\s*([\d.]+)(px|rem|em)\)/gu)].every(
            ([, kind, amount, unit]) => {
                const pixels = Number(amount) * (unit === 'px' ? 1 : 16);
                return kind === 'min' ? width >= pixels : width <= pixels;
            }
        );
    });

const trackCount = (value) => {
    if (!value || value === 'none' || value.startsWith('subgrid')) return 1;
    return splitTopLevel(value.replaceAll(/\[[^\]]*\]/gu, ' '), ' ').reduce((count, token) => {
        const repeat = token.match(/^repeat\(\s*(\d+)\s*,/u);
        return count + (repeat ? Number(repeat[1]) : 1);
    }, 0);
};

/* ---------- 1. The root font size is the owner's fluid clamp, declared once ---------- */
const rootFontRules = rules.filter(
    (rule) =>
        rule.selectors.some((selector) => selector === 'html' || selector === ':root') && declares(rule, /^font-size$/u)
);
const expectedRootFont = 'clamp(17px, 13px + 0.5vw, 32px)';
if (rootFontRules.length !== 1) {
    fail(`root type: expected one root font-size declaration, found ${rootFontRules.length}`);
} else if (rootFontRules[0].media.length > 0) {
    fail('root type: the root font size is declared inside a media query');
} else if (valueOf(rootFontRules[0], 'font-size').replaceAll(/\s+/gu, ' ') !== expectedRootFont) {
    fail(`root type: the root font size must be ${expectedRootFont}`);
}

/* ---------- 2. Tokens defined in tokens.css have one owner ---------- */
const tokenPath = resolve(styleDirectory, 'tokens.css');
const isRootSelector = (selector) => /^(?::root|html)(?:\[[^\]]+\])*(?:\.[\w-]+)*$/u.test(selector);
const tokenNames = new Set(
    rules
        .filter((rule) => rule.file === tokenPath && rule.selectors.some(isRootSelector))
        .flatMap((rule) => rule.declarations.map(({ property }) => property).filter((name) => name.startsWith('--')))
);
if (tokenNames.size === 0) fail('tokens: tokens.css declares no custom properties at the root');
for (const rule of rules.filter(
    (candidate) => candidate.file !== tokenPath && candidate.selectors.some(isRootSelector)
)) {
    for (const { property } of rule.declarations) {
        if (tokenNames.has(property)) fail(`tokens: ${display(rule.file)} redeclares ${property} at the root`);
    }
}

/* ---------- 3. Focus styling never changes geometry ---------- */
const geometry =
    /^(?:padding|margin|inset)(?:-[\w-]+)?$|^(?:top|right|bottom|left|width|height|min-width|min-height|max-width|max-height|font-size|line-height|border-width|border-(?:top|right|bottom|left|block|inline)-width)$/u;
for (const rule of rules) {
    const focusSelectors = rule.selectors.filter(
        (selector) => /:focus(?:-visible|-within)?\b/u.test(selector) && !/::[\w-]+/u.test(selector)
    );
    if (focusSelectors.length === 0) continue;
    const moved = rule.declarations.find(({ property }) => geometry.test(property));
    if (moved) fail(`focus: ${focusSelectors[0]} changes ${moved.property} in ${display(rule.file)}`);
}

/* ---------- 4. Hover and boxed surfaces declare their own padding ---------- */
/*
 * A surface counts as padded when its own selector, a shorter form of it (".btn" for ".btn.primary"), or a selector
 * for content inside it declares padding, or when it is a fixed icon box that centres its content. As a last resort a
 * card counts when padded content sits inside its nearest component class, because the card's text then never
 * meets the painted edge.
 */
const expandIs = (selector) => {
    const match = selector.match(/:is\(((?:[^()]|\([^()]*\))*)\)/u);
    if (!match) return [selector];
    return splitTopLevel(match[1], ',').flatMap((option) => expandIs(selector.replace(match[0], option)));
};
const paddingProperty = /^padding(?:-(?:inline|block|left|right|top|bottom)(?:-(?:start|end))?)?$/u;
const paddedSelectors = new Set();
const centredBoxes = new Set();
for (const rule of rules) {
    const padded = declares(rule, paddingProperty);
    const centred =
        rule.declarations.some(
            ({ property, value }) =>
                /^(?:place-items|place-content|justify-content)$/u.test(property) && /center/u.test(value)
        ) && declares(rule, /^(?:width|inline-size|aspect-ratio)$/u);
    for (const selector of rule.selectors.flatMap((candidate) => expandIs(candidate))) {
        if (padded) paddedSelectors.add(selector);
        if (centred) centredBoxes.add(selector);
    }
}
const paintsBackground = (rule) =>
    rule.declarations.some(
        ({ property, value }) =>
            /^background(?:-color|-image)?$/u.test(property) &&
            !/^(?:none|transparent|inherit|initial|unset|revert|revert-layer|currentcolor)$/iu.test(value)
    );
const withoutNested = (selector) => selector.replaceAll(/:(?:has|not|where)\((?:[^()]|\([^()]*\))*\)/gu, '');
const lastCompound = (selector) => splitTopLevel(selector.replaceAll(/\s*([>+~])\s*/gu, ' $1 '), ' ').at(-1) ?? '';
const shorterForms = (selector) => {
    const forms = [selector];
    let current = selector;
    while (/[.[:][^.[:\s>+~]*$/u.test(current)) {
        const next = current.replace(/(?:\.[\w-]+|\[[^\]]*\]|:[\w-]+(?:\([^)]*\))?)$/u, '');
        if (!next || next === current || /[\s>+~]$/u.test(next)) break;
        forms.push(next);
        current = next;
    }
    return forms;
};
const insidePaddedComponent = (selector) => {
    const component = selector.match(/\.[\w-]+(?=[^.]*$)/u)?.[0];
    if (!component) return false;
    return [...paddedSelectors].some((padded) => {
        if (padded.includes(':hover')) return false;
        const at = padded.indexOf(component);
        return at >= 0 && /^[\s>~+]+\S/u.test(padded.slice(at + component.length));
    });
};
const isPadded = (base) =>
    expandIs(base).every(
        (option) =>
            shorterForms(option.trim()).some(
                (form) =>
                    [...paddedSelectors].some(
                        (padded) =>
                            padded === form ||
                            form.endsWith(` ${padded}`) ||
                            padded.endsWith(` ${form}`) ||
                            padded.startsWith(`${form} `) ||
                            centredBoxes.has(form)
                    ) || centredBoxes.has(form)
            ) || insidePaddedComponent(option)
    );

for (const rule of rules.filter(paintsBackground)) {
    for (const selector of rule.selectors) {
        if (!/:hover\b/u.test(lastCompound(withoutNested(selector)))) continue;
        const base = selector
            .replace(/:is\((?:[^()]*:hover[^()]*)\)(?=[^ ]*$)/u, '')
            .replace(/:hover(?=[^ ]*$)/u, '')
            .trim();
        if (!declares(rule, paddingProperty) && !isPadded(base)) {
            fail(`hover: ${selector} paints a background but ${base} declares no padding (${display(rule.file)})`);
        }
    }
}

/* A full border around a painted box marks a surface that holds content. Media frames that clip are exempt. */
const framesBox = (rule) =>
    rule.declarations.some(
        ({ property, value }) =>
            (property === 'border' && !/^(?:0|none)(?:\s|$)/u.test(value) && /\d/u.test(value)) ||
            (property === 'border-width' && !/^0(?:px|rem)?$/u.test(value))
    );
for (const rule of rules.filter((candidate) => paintsBackground(candidate) && framesBox(candidate))) {
    if (/^(?:hidden|clip)$/u.test(valueOf(rule, 'overflow') ?? '')) continue;
    for (const selector of rule.selectors) {
        if (/:(?:hover|focus|active|checked|disabled)|\[aria-|::/u.test(selector)) continue;
        if (!declares(rule, paddingProperty) && !isPadded(selector)) {
            fail(`boxed surface: ${selector} has a background and border but no padding (${display(rule.file)})`);
        }
    }
}

/* ---------- 5. Heroes use multi-column grids on desktop ---------- */
const heroSelectors = new Set(
    rules.flatMap((rule) =>
        rule.selectors.filter(
            (selector) =>
                /^(?:[^ ]+ )?\.[\w-]*(?:hero|frontis)[\w-]*$/u.test(selector) || selector === '.pagehead.with-plate'
        )
    )
);
for (const selector of heroSelectors) {
    const desktop = rules
        .filter(
            (rule) =>
                rule.selectors.includes(selector) &&
                declares(rule, /^grid-template-columns$/u) &&
                !rule.supports &&
                mediaMatches(rule.media, 1440)
        )
        .at(-1);
    if (desktop && trackCount(valueOf(desktop, 'grid-template-columns')) < 2) {
        fail(`hero: ${selector} collapses to one column at desktop widths (${display(desktop.file)})`);
    }
}
if (![...heroSelectors].includes('.pagehead.with-plate')) {
    fail('hero: the shared .pagehead.with-plate head no longer defines its plate column');
}

/* ---------- 6. The compact header stays one row between 761 and 1100 wide ---------- */
const headerTarget = /(?:^|[ >])\.(?:world-header|topbar|topbar-inner)(?:\.[\w-]+)*$/u;
for (const width of [761, 900, 1100]) {
    for (const rule of rules.filter(
        (candidate) =>
            candidate.selectors.some((selector) => headerTarget.test(selector)) && mediaMatches(candidate.media, width)
    )) {
        const rows = valueOf(rule, 'grid-template-rows');
        const areas = valueOf(rule, 'grid-template-areas');
        if (
            (rows && trackCount(rows) > 1) ||
            (areas && (areas.match(/["'][^"']*["']/gu)?.length ?? 0) > 1) ||
            valueOf(rule, 'flex-wrap') === 'wrap' ||
            valueOf(rule, 'flex-direction')?.startsWith('column')
        ) {
            fail(`header: ${rule.selectors.join(', ')} becomes more than one row at ${width}px`);
        }
    }
}

/* ---------- 7. The shared system sizes in rem ---------- */
const sharedStylesheets = [
    'tokens.css',
    'theatre.css',
    'theatre-pages/00-shared.css',
    'components/atmosphere.css',
    'components/subject-art.css',
    'components/search.css',
    'ui-refinement/01-keyboard-states.css',
    'ui-refinement/06-action-feedback.css',
].map((file) => resolve(styleDirectory, file));
for (const rule of rules.filter((candidate) => sharedStylesheets.includes(candidate.file))) {
    for (const { property, value } of rule.declarations) {
        if (property === 'font-size' && rule.selectors.some((selector) => selector === 'html')) continue;
        if (property.startsWith('--') && /^url\(/u.test(value)) continue;
        const pixels = value.replaceAll(/url\([^)]*\)/gu, '').match(/-?\d*\.?\d+px\b/gu) ?? [];
        const loose = pixels.filter((amount) => !/^-?(?:0|1|2)px$/u.test(amount));
        if (loose.length > 0) {
            fail(`rem sizing: ${rule.selectors[0]} uses ${loose[0]} in ${display(rule.file)}`);
        }
    }
}

/* ---------- 8. Shell keyboard, footer, and runtime behaviour ---------- */
const source = (path) => readFileSync(resolve(path), 'utf8');
const siteHeaderSource = source('src/components/SiteHeader.astro');
for (const marker of [
    "aria-controls='world-primary-navigation'",
    "aria-expanded='false'",
    "event.key === 'Escape'",
    "primaryNavigation.addEventListener('focusout'",
    "document.addEventListener('pointerdown'",
    'primaryNavigation.inert',
    'menuToggle.focus(',
]) {
    if (!siteHeaderSource.includes(marker)) fail(`compact navigation: missing interaction contract ${marker}`);
}
if (!source('src/components/SiteSpine.astro').includes("id='world-primary-navigation'")) {
    fail('compact navigation: the site tree no longer carries the id the menu button controls');
}

const siteFooterSource = source('src/components/SiteFooter.astro');
if (
    !/href='https:\/\/github\.com\/[^']+'[\s\S]*?aria-label='[^']*\(opens in a new tab\)'[\s\S]*?\bph-github-logo\b/u.test(
        siteFooterSource
    )
) {
    fail('site footer: the GitHub link has lost its icon or its accessible new-tab name');
}
if (!/href=\{steamPatch\.url\}[\s\S]*?aria-label=\{`[^`]*\(opens in a new tab\)`\}/u.test(siteFooterSource)) {
    fail('site footer: the verified Steam build link has lost its accessible new-tab name');
}

const shellRuntimeSource = source('src/scripts/shell-runtime.ts');
for (const [marker, message] of [
    ["'--sticky-top'", 'does not publish the top bar height'],
    ["'--toolbar-h'", 'does not publish the toolbar height'],
    ['reducedMotion.matches', 'does not respect reduced motion'],
    ["'shell:refresh'", 'does not expose its refresh signal'],
    ['\'.rail-toc a[href^="#"]\'', 'does not spy on the rail contents list'],
    ['[data-open-search]', 'does not open the palette from search triggers'],
    ['/search-index.json', 'does not load the shared search index'],
]) {
    if (!shellRuntimeSource.includes(marker)) fail(`shell runtime: ${message}`);
}

const knowledgeSearchSource = source('src/scripts/knowledge-search.ts');
if (!knowledgeSearchSource.includes('/search-index.json')) {
    fail('knowledge search: does not lazily load /search-index.json');
}

const balancedGridSource = source('src/scripts/balanced-grid.ts');
for (const [marker, message] of [
    ['ResizeObserver', 'does not react to container-width changes'],
    ['MutationObserver', 'does not react to filtering or disclosure changes'],
    ['mutationObserver.observe(document.body', 'does not relayout rows when an ancestor becomes visible'],
    ['window.requestAnimationFrame(update)', 'does not batch layout reads and writes'],
    ['itemCount % naturalColumns !== 1', 'does not detect a one-card final row'],
    ['grid.style.gridTemplateColumns', 'does not apply the balanced column count'],
    ["grid.dataset.balancedGridOrphan = 'center'", 'does not center an unavoidable final singleton'],
    ["grid.dataset.balancedGridLayout === 'justified'", 'does not distinguish content-weighted rows'],
    ['const distributeWidths', 'does not distribute each row by its content load'],
    ['const raggedness =', 'does not compare candidate widths by row raggedness'],
    ['pass < 4', 'does not converge card widths after text reflows'],
    ['widths = bestWidths', 'does not keep the least ragged measured row'],
    ["item.setAttribute('data-balanced-grid-justified-item'", 'does not expose justified-item state'],
    ["row[0]?.setAttribute('data-balanced-grid-row-start'", 'does not expose row edges'],
    ['minimumItemWidth * 1.35', 'lets a singleton card expand to the full width'],
    ['columns === 1 ? rowWidth', 'caps every card in a single column as an orphan'],
    ["grid.dataset.balancedGridAlign === 'row'", 'does not distinguish aligned rows'],
    ["item.style.alignSelf = alignRows ? 'stretch' : 'flex-start'", 'lets page CSS defeat row alignment'],
    ['item.style.flexBasis', 'does not apply resolved row widths'],
    ['const tightenRowWidths', 'does not close visible row holes'],
    ['heightRange * 1000', 'does not prioritise the row silhouette'],
    ["grid.dataset.balancedGridBalance === 'tight'", 'does not scope tight balancing'],
    ["grid.dataset.balancedGridBalance !== 'equal'", 'does not keep equal widths for uniform rows'],
    ["'balanced-grid:change'", 'does not expose a filter-driven relayout signal'],
]) {
    if (!balancedGridSource.includes(marker)) fail(`balanced grids: ${message}`);
}
if (
    balancedGridSource.includes("grid.dataset.balancedGridLayout === 'masonry'") ||
    balancedGridSource.includes('translate3d(')
) {
    fail('balanced grids: rejected masonry positioning has been reintroduced');
}
const balancedRules = rules.filter((rule) => rule.file === resolve(styleDirectory, 'components/reading-tools.css'));
const ruleFor = (selector) => balancedRules.find((rule) => rule.selectors.includes(selector));
const orphan = ruleFor("[data-balanced-grid-orphan='center'] > [data-balanced-grid-orphan-item]");
if (!orphan || valueOf(orphan, 'grid-column') !== '1 / -1' || valueOf(orphan, 'justify-self') !== 'center') {
    fail('balanced grids: unavoidable final entries are not centered at their card width');
}
const justified = ruleFor("[data-balanced-grid-layout='justified']");
if (!justified || !/^flex/u.test(valueOf(justified, 'display') ?? '') || valueOf(justified, 'flex-wrap') !== 'wrap') {
    fail('balanced grids: content-weighted rows are not rendered as wrapping rows');
}

const contentRuntimeSource = source('src/scripts/content-runtime.ts');
if (
    !contentRuntimeSource.includes("import { startBalancedGridLayout } from './balanced-grid'") ||
    !contentRuntimeSource.includes("startIsolated('balanced grid layout', startBalancedGridLayout)")
) {
    fail('balanced grids: the content runtime no longer starts the layout controller in isolation');
}
if (!contentRuntimeSource.includes("scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' })")) {
    fail('scroll rows: focused controls in horizontally scrolling rows are no longer revealed');
}

const viewFragmentSource = source('src/scripts/view-fragment-navigation.ts');
for (const marker of [
    "document.documentElement.style.scrollBehavior = 'auto'",
    "url.hash = ''",
    "document.readyState === 'complete'",
    'if (pageReady && (stableFrames >= 3',
    "grid.hasAttribute('data-balanced-grid-columns')",
    "document.fonts.status === 'loaded'",
    'target.getBoundingClientRect().top + window.scrollY',
    'layout === previousLayout',
    '!movingContent',
    'headerHeight + 16',
    "behavior: instant ? 'instant' : 'smooth'",
    "['wheel', 'touchstart', 'pointerdown', 'keydown']",
    "document.dispatchEvent(new Event('balanced-grid:change'))",
    'document.documentElement.style.scrollBehavior = initialInlineScrollBehavior',
]) {
    if (!viewFragmentSource.includes(marker)) {
        fail(`view fragments: initial anchors can race view activation (missing ${marker})`);
    }
}

if (failures.length > 0) {
    console.error(`Layout contract audit failed with ${failures.length} issue(s):`);
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exitCode = 1;
} else {
    console.warn(JSON.stringify({ layoutContractAudit: 'passed', stylesheets: stylesheets.size, rules: rules.length }));
}
