import { guideChapters, guideMilestones } from '../content/guide';
import { collectionSlug } from '../content/knowledge';
import { isObject, isReference } from './presentation';
import {
    getFieldBySuffix,
    getPublication,
    getRecord,
    getRecordName,
    isReaderFacingRecord,
    pageHref,
    recordHref,
    slugify,
    type JsonValue,
} from './publication';

export type SpineGroupKey = 'guide' | 'knowledge' | 'builds' | 'tiers';

export type SpineItem = {
    key: string;
    href: string;
    label: string;
    meta?: string;
    rating?: string;
    sub?: boolean;
    current?: 'page' | 'true';
};

export type SpineGroup = {
    key: SpineGroupKey;
    label: string;
    href: string;
    count: string;
    items: SpineItem[];
    current: boolean;
    hubCurrent: boolean;
};

type Chapter = { id: string; number: number; title: string; href: string };
type Milestone = { id: string; title: string; href: string; chapters: Chapter[]; range: string };
type Aspect = { slug: string; name: string; href: string; rating: string };
type Weapon = { name: string; href: string; guide: (typeof publication.records)[number]; aspects: Aspect[] };
type Collection = { slug: string; label: string; href: string; count: number };
type TierList = { slug: string; label: string; href: string };

/* Reading order and spine labels for the reference collections. Unlisted collections follow with their page title. */
const collectionLabels: ReadonlyArray<readonly [string, string]> = [
    ['boons', 'Gods and Boons'],
    ['weapons', 'Weapons and aspects'],
    ['arcana', 'Arcana Cards'],
    ['keepsakes', 'Keepsakes'],
    ['hammers', 'Daedalus Hammers'],
    ['hexes', 'Hexes'],
    ['familiars', 'Familiars'],
    ['incantations', 'Incantations'],
    ['resources', 'Resources'],
    ['regions', 'Regions'],
    ['enemies', 'Enemies'],
    ['relationships', 'Relationships'],
    ['prophecies', 'Fated List'],
    ['oath', 'Oath and Fear'],
    ['story', 'Story'],
    ['achievements', 'Achievements'],
];

/* The order the game unlocks its weapons, matching the builds index. */
const weaponUnlockOrder = [
    "Witch's Staff",
    'Sister Blades',
    'Umbral Flames',
    'Moonstone Axe',
    'Argent Skull',
    'Black Coat',
] as const;

const publication = getPublication();

const milestones: Milestone[] = guideMilestones.map((milestone) => {
    const chapters = guideChapters.flatMap((chapter, index) =>
        chapter.milestone === milestone.id
            ? [{ id: chapter.id, number: index + 1, title: chapter.title, href: `/guide/${chapter.id}/` }]
            : []
    );
    const first = chapters[0]?.number ?? 0;
    const last = chapters.at(-1)?.number ?? first;
    return {
        id: milestone.id,
        title: milestone.title,
        href: `/guide/#${milestone.id}`,
        chapters,
        range: first === last ? String(first) : `${first}–${last}`,
    };
});

const referencePages = publication.pages.filter((page) => page.pageKind === 'reference');
const publicRecordCount = (recordKeys: string[]): number =>
    recordKeys.filter((key) => {
        const record = getRecord(key);
        return record !== undefined && isReaderFacingRecord(record);
    }).length;
const collectionPosition = new Map(collectionLabels.map(([slug], index) => [slug, index]));
const collections: Collection[] = referencePages
    .map((page) => {
        const slug = collectionSlug(page);
        const label = collectionLabels.find(([candidate]) => candidate === slug)?.[1] ?? page.title;
        return { slug, label, href: pageHref(page), count: publicRecordCount(page.recordKeys) };
    })
    .filter((collection) => collection.count > 0)
    .sort(
        (a, b) =>
            (collectionPosition.get(a.slug) ?? collectionLabels.length) -
                (collectionPosition.get(b.slug) ?? collectionLabels.length) || a.label.localeCompare(b.label)
    );

const aspectGuides = new Map(
    publication.records
        .filter((record) => record.recordType === 'editorial/aspect-guide' && record.public)
        .map((record) => [record.id, record])
);
const weaponPosition = new Map<string, number>(weaponUnlockOrder.map((name, index) => [name, index]));
const weapons: Weapon[] = publication.records
    .filter((record) => record.recordType === 'editorial/weapon-guide' && record.public)
    .map((guide) => {
        const name = getRecordName(guide);
        const subjects = getFieldBySuffix<JsonValue>(guide, 'subject-aspects');
        const references =
            isObject(subjects) && Array.isArray(subjects.aspects) ? subjects.aspects.filter(isReference) : [];
        const aspects = references.flatMap((reference) => {
            const aspectGuide = aspectGuides.get(reference.id);
            if (!aspectGuide) return [];
            const href = recordHref(aspectGuide);
            const ranks = getFieldBySuffix<JsonValue>(aspectGuide, 'rank-evaluations');
            return [
                {
                    slug: href.replace(/^\/knowledge\/builds\/|\/$/gu, ''),
                    name: getRecordName(aspectGuide),
                    href,
                    rating: isObject(ranks) && typeof ranks.overallRating === 'string' ? ranks.overallRating : '',
                },
            ];
        });
        return { name, href: `/knowledge/builds/#${slugify(name)}`, guide, aspects };
    })
    .sort(
        (a, b) =>
            (weaponPosition.get(a.name) ?? weaponUnlockOrder.length) -
                (weaponPosition.get(b.name) ?? weaponUnlockOrder.length) || a.name.localeCompare(b.name)
    );

/** Weapons in unlock order with their aspect builds and ratings, shared by the spine and the home page. */
export const siteWeapons: readonly Weapon[] = weapons;

const tierLists: TierList[] = publication.pages
    .filter((page) => page.pageKind === 'tier-list')
    .map((page) => ({ slug: collectionSlug(page), label: page.title, href: pageHref(page) }));

const normalizePath = (pathname: string): string => {
    const path = pathname.replace(/index\.html$/u, '').replace(/\.html$/u, '/');
    return path.endsWith('/') ? path : `${path}/`;
};

const groupFor = (path: string): SpineGroupKey | null => {
    if (path === '/guide/' || path.startsWith('/guide/')) return 'guide';
    if (path.startsWith('/knowledge/builds/')) return 'builds';
    if (path.startsWith('/knowledge/tier-lists/')) return 'tiers';
    if (path.startsWith('/knowledge/')) return 'knowledge';
    return null;
};

/** Builds the four spine groups for one page and marks the current page and its group. */
export function getSpineGroups(pathname: string): SpineGroup[] {
    const path = normalizePath(pathname);
    const area = groupFor(path);
    const currentFor = (href: string): 'page' | undefined => (normalizePath(href) === path ? 'page' : undefined);

    const currentChapter = guideChapters.find((chapter) => path === `/guide/${chapter.id}/`);
    const overviewItem: SpineItem = {
        key: 'guide-overview',
        href: '/guide/overview/',
        label: 'Full route overview',
        current: currentFor('/guide/overview/'),
    };
    const guideItems: SpineItem[] = [
        overviewItem,
        ...milestones.flatMap((milestone): SpineItem[] => {
            const head: SpineItem = {
                key: `milestone-${milestone.id}`,
                href: milestone.href,
                label: milestone.title,
                meta: milestone.range,
            };
            if (currentChapter?.milestone !== milestone.id) {
                return [head];
            }
            return [
                head,
                ...milestone.chapters.map((chapter) => ({
                    key: `chapter-${chapter.id}`,
                    href: chapter.href,
                    label: `${String(chapter.number).padStart(2, '0')}\u00a0 ${chapter.title}`,
                    sub: true,
                    current: currentFor(chapter.href),
                })),
            ];
        }),
    ];

    const recordCollection = path.match(/^\/knowledge\/records\/([^/]+)\//u)?.[1];
    const knowledgeItems = collections.map((collection): SpineItem => ({
        key: `collection-${collection.slug}`,
        href: collection.href,
        label: collection.label,
        meta: collection.count.toLocaleString('en-US'),
        current: currentFor(collection.href) ?? (recordCollection === collection.slug ? 'true' : undefined),
    }));

    const currentAspect = weapons
        .flatMap((weapon) => weapon.aspects.map((aspect) => ({ weapon, aspect })))
        .find(({ aspect }) => normalizePath(aspect.href) === path);
    const buildItems = weapons.flatMap((weapon): SpineItem[] => {
        const head: SpineItem = {
            key: `weapon-${slugify(weapon.name)}`,
            href: weapon.href,
            label: weapon.name,
            meta: String(weapon.aspects.length),
        };
        if (currentAspect?.weapon !== weapon) return [head];
        return [
            head,
            ...weapon.aspects.map((aspect) => ({
                key: `aspect-${aspect.slug}`,
                href: aspect.href,
                label: aspect.name,
                rating: aspect.rating,
                sub: true,
                current: currentFor(aspect.href),
            })),
        ];
    });

    const tierItems = tierLists.map((list): SpineItem => ({
        key: `tier-${list.slug}`,
        href: list.href,
        label: list.label,
        current: currentFor(list.href),
    }));

    const groups: Array<Omit<SpineGroup, 'current' | 'hubCurrent'>> = [
        {
            key: 'guide',
            label: 'Walkthrough',
            href: '/guide/',
            count: `${guideChapters.length} chapters`,
            items: guideItems,
        },
        {
            key: 'knowledge',
            label: 'Knowledge',
            href: '/knowledge/',
            count: `${collections.length} collections`,
            items: knowledgeItems,
        },
        {
            key: 'builds',
            label: 'Builds',
            href: '/knowledge/builds/',
            count: `${weapons.length} weapons`,
            items: buildItems,
        },
        {
            key: 'tiers',
            label: 'Tier lists',
            href: '/knowledge/tier-lists/',
            count: `${tierLists.length} lists`,
            items: tierItems,
        },
    ];

    return groups.map((group) => ({
        ...group,
        current: group.key === area,
        hubCurrent: normalizePath(group.href) === path,
    }));
}

/** The four destinations of the home top bar. */
export const primaryDestinations = [
    { key: 'guide', label: 'Walkthrough', href: '/guide/' },
    { key: 'knowledge', label: 'Knowledge', href: '/knowledge/' },
    { key: 'builds', label: 'Builds', href: '/knowledge/builds/' },
    { key: 'tiers', label: 'Tier lists', href: '/knowledge/tier-lists/' },
] as const;
