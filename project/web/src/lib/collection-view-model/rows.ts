import {
    asCostItems,
    cleanReaderText,
    collectReferences,
    isObject,
    isReference,
    readableRules,
    recordSummary,
    type CostItem,
} from '../presentation';
import {
    getFieldBySuffix,
    getPublication,
    getRecord,
    getRecordName,
    recordHref,
    recordTypeLabel,
    slugify,
    type JsonValue,
    type PublicationRecord,
} from '../publication';
import { getCollectionSubjectArt, getRecordSubjectArt, type SubjectArt } from '../subject-art';
import { getDivineTheme, type DivineTheme } from '../divine-theme';

export type CollectionCell = { label: string; text: string; records?: PublicationRecord[]; costs?: CostItem[] };
export type CollectionRow = {
    record: PublicationRecord;
    name: string;
    href?: string;
    kind: string;
    summary: string;
    art: SubjectArt;
    cells: CollectionCell[];
    rating: string;
    needs: { rules: string[]; groups: PublicationRecord[][]; records: PublicationRecord[] };
    filter: string;
};
export type CollectionGroup = {
    id: string;
    name: string;
    rule: string;
    art: SubjectArt;
    theme?: DivineTheme;
    rows: CollectionRow[];
};

const text = (value: JsonValue | undefined): string =>
    typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
const title = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);
const referencedRecords = (value: JsonValue | undefined): PublicationRecord[] =>
    value === undefined
        ? []
        : collectReferences(value, 250).flatMap((reference) => {
              const record = getRecord(`${reference.recordType}:${reference.id}`);
              return record?.public ? [record] : [];
          });
const rules = (value: JsonValue | undefined): string[] => readableRules(value);
const property = (value: JsonValue | undefined, key: string): JsonValue | undefined =>
    isObject(value) ? value[key] : undefined;
const slotSuffixes: Record<string, string> = {
    WeaponBoon: 'Attack',
    SpecialBoon: 'Special',
    CastBoon: 'Cast',
    SprintBoon: 'Sprint',
    ManaBoon: 'Magick',
};
const coreSlot = (record: PublicationRecord): string | undefined => {
    const suffix = Object.keys(slotSuffixes).find((suffix) => record.id.endsWith(suffix));
    if (!suffix) return undefined;
    const prefix = record.id.slice(0, -suffix.length);
    return Object.keys(slotSuffixes).every((part) => getRecord(`mechanics/boon:${prefix}${part}`))
        ? slotSuffixes[suffix]
        : undefined;
};
export const boonKind = (record: PublicationRecord): string => {
    if (record.recordType !== 'mechanics/boon') return recordTypeLabel(record.recordType);
    const kind = text(getFieldBySuffix(record, 'kind'));
    return kind === 'normal' ? (coreSlot(record) ? 'Core' : 'Support') : title(kind);
};

export const collectionRatings = (): Map<string, string> =>
    new Map(
        getPublication().records.flatMap((record) => {
            const context = getFieldBySuffix(record, 'subject-context');
            const subject = property(context, 'subject');
            if (!isReference(subject)) return [];
            const guidance =
                getFieldBySuffix(record, 'rating-guidance') ?? getFieldBySuffix(record, 'rating-choice-guidance');
            const rating = text(getFieldBySuffix(record, 'rating')) || text(property(guidance, 'rating'));
            return rating ? [[`${subject.recordType}:${subject.id}`, rating] as const] : [];
        })
    );

export function collectionRow(
    record: PublicationRecord,
    slug: string,
    ratingByKey = collectionRatings()
): CollectionRow {
    const name = getRecordName(record);
    const summary = recordSummary(record);
    const field = (suffix: string): JsonValue | undefined => getFieldBySuffix(record, suffix);
    let kind = recordTypeLabel(record.recordType);
    let cells: CollectionCell[] = [];
    let requirement = field('unlock-requirements') ?? field('requirements');
    if (slug === 'boons') {
        kind = boonKind(record);
        const slot = coreSlot(record);
        const elements = Array.isArray(field('elements'))
            ? (field('elements') as JsonValue[])
                  .map((value) => (typeof value === 'string' ? cleanReaderText(value) : ''))
                  .filter(Boolean)
                  .join(' · ')
            : '';
        cells = [
            { label: 'Slot', text: slot || kind },
            { label: 'Element', text: elements },
        ];
        requirement = field('prerequisites');
    } else if (slug === 'enemies') {
        const classification = field('classification');
        kind = Array.isArray(property(classification, 'classifications'))
            ? (property(classification, 'classifications') as JsonValue[])
                  .map((value) => title(text(value)))
                  .join(' · ')
            : kind;
        cells = [
            { label: 'Maximum Life', text: text(property(field('stats'), 'maximum-life')) },
            {
                label: 'Regions',
                text: referencedRecords(property(classification, 'regions')).map(getRecordName).join(' · '),
            },
        ];
    } else if (slug === 'arcana') {
        cells = [{ label: 'Grasp', text: text(field('grasp-cost')) }];
    } else if (slug === 'weapons') {
        cells = [
            { label: 'Kind', text: kind },
            {
                label: 'Ranks',
                text: Array.isArray(field('rank-costs')) ? String((field('rank-costs') as JsonValue[]).length) : '',
            },
        ];
    } else if (slug === 'hammers') {
        const compatibility = field('compatibility');
        cells = [
            {
                label: 'Weapon',
                text: referencedRecords(property(compatibility, 'weapon')).map(getRecordName).join(' · '),
            },
        ];
        requirement = property(compatibility, 'allowedAspects');
    } else if (slug === 'keepsakes') {
        const acquisition = field('acquisition');
        cells = [
            {
                label: 'First gift',
                text: referencedRecords(property(acquisition, 'relationship')).map(getRecordName).join(' · '),
            },
        ];
        requirement = property(acquisition, 'requirements');
    } else if (slug === 'relationships') {
        const track = field('gift-track');
        cells = [
            { label: 'Hearts', text: text(property(track, 'maximumHearts')) },
            { label: 'First gift reward', text: referencedRecords(field('rewards')).map(getRecordName).join(' · ') },
        ];
        requirement = property(track, 'firstGiftRequirements');
    } else if (slug === 'hexes') {
        const effect = field('base-effect');
        const metrics = property(effect, 'effects');
        const cost = Array.isArray(metrics)
            ? metrics.flatMap((metric) => {
                  const values = property(property(metric, 'result'), 'values');
                  return Array.isArray(values)
                      ? values
                            .filter((value) => property(value, 'id') === 'ManaCost')
                            .map((value) => text(property(property(value, 'resolution'), 'value')))
                      : [];
              })[0]
            : '';
        cells = [
            { label: 'Magick', text: cost },
            {
                label: 'Path upgrades',
                text: Array.isArray(field('path-upgrades'))
                    ? String((field('path-upgrades') as JsonValue[]).length)
                    : '',
            },
        ];
    } else if (slug === 'incantations') {
        const costs = field('costs');
        cells = [{ label: 'Cost', text: '', costs: costs ? asCostItems(costs) : [] }];
    } else if (slug === 'resources') {
        cells = [{ label: 'Uses', text: '', records: referencedRecords(field('uses')) }];
        requirement = field('acquisition-locations');
    } else if (slug === 'prophecies') {
        cells = [{ label: 'Reward', text: '', records: referencedRecords(field('rewards')) }];
    } else if (slug === 'regions') {
        cells = [{ label: 'Kind', text: kind }];
    } else if (slug === 'oath') {
        const ranks = property(field('rank-effects'), 'ranks');
        cells = [
            {
                label: 'Fear',
                text: Array.isArray(ranks)
                    ? ranks
                          .map((rank) => text(property(rank, 'fear')))
                          .filter(Boolean)
                          .join(' · ')
                    : '',
            },
        ];
    }
    const choiceGroups = property(requirement, 'choiceGroups');
    const groups = Array.isArray(choiceGroups)
        ? choiceGroups.map(referencedRecords).filter((group) => group.length)
        : [];
    const needRecords = groups.length ? [] : referencedRecords(requirement);
    const rating = ratingByKey.get(record.key) || text(property(field('leveling-priority'), 'priority'));
    const href = recordHref(record);
    return {
        record,
        name,
        href: href === `/knowledge/${slug}/` ? undefined : href,
        kind,
        summary,
        art: getRecordSubjectArt(record),
        cells,
        rating,
        needs: { rules: rules(requirement), groups, records: needRecords },
        filter: [name, kind, summary, ...cells.map((cell) => cell.text), ...rules(requirement)]
            .join(' ')
            .toLocaleLowerCase(),
    };
}

export function buildCollectionGroups(slug: string, records: PublicationRecord[]): CollectionGroup[] {
    const ratingByKey = collectionRatings();
    const publication = getPublication();
    const gods = publication.records.filter((record) => record.recordType === 'mechanics/god' && record.public);
    const godNames = new Set(gods.map(getRecordName));
    const friends = new Set(
        publication.records
            .filter((record) => record.recordType === 'world-progression/encounter-friend' && record.public)
            .map(getRecordName)
    );
    const grouped = new Map<string, CollectionGroup>();
    for (const record of records) {
        const field = (suffix: string): JsonValue | undefined => getFieldBySuffix(record, suffix);
        let name = recordTypeLabel(record.recordType);
        let art = getCollectionSubjectArt(slug);
        let rule = '';
        let theme: DivineTheme | undefined;
        let parent: PublicationRecord | undefined;
        if (slug === 'weapons' || slug === 'hammers') {
            parent =
                record.recordType === 'mechanics/weapon'
                    ? record
                    : referencedRecords(field('weapon') ?? property(field('compatibility'), 'weapon'))[0];
        } else if (slug === 'enemies') {
            parent = referencedRecords(property(field('classification'), 'regions'))[0];
            if (!parent) name = 'Other encounters';
        } else if (slug === 'regions') {
            parent =
                record.recordType === 'world-progression/region'
                    ? record
                    : referencedRecords(
                          field('region') ??
                              property(
                                  (property(field('appearance'), 'locations') as JsonValue[] | undefined)?.[0],
                                  'region'
                              )
                      )[0];
            if (!parent && record.recordType === 'mechanics/encounter-aid') {
                const provider = referencedRecords(field('provider'))[0];
                parent =
                    provider &&
                    referencedRecords(
                        property(
                            (
                                property(getFieldBySuffix(provider, 'appearance'), 'locations') as
                                    JsonValue[] | undefined
                            )?.[0],
                            'region'
                        )
                    )[0];
            }
            if (!parent) {
                const route = text(property(field('route'), 'id'));
                name = route ? title(route) : 'Crossroads and other encounters';
            }
        } else if (slug === 'resources') {
            const acquisition = referencedRecords(field('acquisition-locations'));
            name = /Seeds|Cloves/.test(getRecordName(record))
                ? 'Seeds'
                : acquisition.some((source) => source.recordType === 'mechanics/cultivation')
                  ? 'Harvested materials'
                  : acquisition.some((source) => source.recordType === 'world-progression/region')
                    ? 'Route materials'
                    : acquisition.some((source) => source.recordType === 'mechanics/market-offer')
                      ? 'Broker materials'
                      : 'Other resources';
        } else if (slug === 'arcana') {
            const grasp = text(field('grasp-cost'));
            name = grasp ? `${grasp} Grasp` : 'Grasp capacity';
        } else if (slug === 'keepsakes' || slug === 'relationships') {
            const character =
                slug === 'relationships'
                    ? getRecordName(record)
                    : referencedRecords(property(field('acquisition'), 'relationship')).map(getRecordName)[0];
            name =
                character && godNames.has(character)
                    ? 'Gods'
                    : character && friends.has(character)
                      ? 'Field encounters'
                      : 'Crossroads and companions';
        } else if (slug === 'prophecies') {
            const types = referencedRecords(field('objectives')).map((reference) => reference.recordType);
            name = types.includes('mechanics/boon')
                ? 'Boon paths'
                : types.some((type) => type.startsWith('mechanics/weapon'))
                  ? 'Weapons and aspects'
                  : types.includes('world-progression/relationship')
                    ? 'Relationships'
                    : 'Other prophecies';
        } else if (slug === 'achievements') {
            const trigger = rules(field('trigger')).join(' ');
            name = /Arcana|weapon|aspect|Boon|Hex/.test(trigger)
                ? 'Triggers mentioning combat and loadouts'
                : /gift|bond|relationship|Nectar/.test(trigger)
                  ? 'Triggers mentioning relationships'
                  : /clear|defeat|Guardian/.test(trigger)
                    ? 'Triggers mentioning route clears'
                    : 'Other achievement triggers';
        } else if (slug === 'story') {
            name = title(text(field('kind'))) || 'Story requirements';
        }
        if (parent) {
            name = getRecordName(parent);
            art = getRecordSubjectArt(parent);
            rule = recordSummary(parent);
            theme = getDivineTheme(parent) ?? undefined;
        }
        const id = `group-${slugify(name)}`;
        const group = grouped.get(id) ?? { id, name, rule, art, theme, rows: [] };
        const row = collectionRow(record, slug, ratingByKey);
        row.filter += ` ${name.toLocaleLowerCase()}`;
        group.rows.push(row);
        grouped.set(id, group);
    }
    const regionOrder = publication.records
        .filter((record) => record.recordType === 'world-progression/region')
        .sort((a, b) => {
            const routeA = getFieldBySuffix(a, 'route');
            const routeB = getFieldBySuffix(b, 'route');
            const rank = (route: JsonValue | undefined): number =>
                isObject(route) ? (route.id === 'underworld' ? 0 : 100) + Number(route.order || 0) : 200;
            return rank(routeA) - rank(routeB);
        })
        .map(getRecordName);
    for (const group of grouped.values()) {
        if (slug === 'weapons')
            group.rows.sort(
                (a, b) =>
                    Number(b.record.recordType === 'mechanics/weapon') -
                    Number(a.record.recordType === 'mechanics/weapon')
            );
    }
    return [...grouped.values()].sort((a, b) => {
        if (slug === 'regions' || slug === 'enemies') {
            const aRoute = regionOrder.indexOf(a.name);
            const bRoute = regionOrder.indexOf(b.name);
            if (aRoute >= 0 || bRoute >= 0) return (aRoute < 0 ? Infinity : aRoute) - (bRoute < 0 ? Infinity : bRoute);
        }
        return a.name.localeCompare(b.name);
    });
}
