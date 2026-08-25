import { getDivineTheme } from '../divine-theme';
import { getFieldBySuffix, type PublicationRecord } from '../publication';
import { collectionRatings, collectionRow, type CollectionGroup } from './rows';

type RecordReference = { id: string; recordType: string };

const isRecordReference = (value: unknown): value is RecordReference =>
    typeof value === 'object' && value !== null && 'id' in value && 'recordType' in value;

export function buildBoonCollectionModel(slug: string, sortedRecords: PublicationRecord[]) {
    if (slug !== 'boons') {
        return {
            divineGroups: [],
            sharedBoonRecords: [],
            legendaryBoons: [],
            duoBoons: [],
            boonGroups: [] as CollectionGroup[],
        };
    }

    const godRecords = sortedRecords.filter((record) => record.recordType === 'mechanics/god');
    const boonRecords = sortedRecords.filter((record) => record.recordType === 'mechanics/boon');
    const legendaryBoons = boonRecords.filter((record) => getFieldBySuffix<string>(record, 'kind') === 'legendary');
    const duoBoons = boonRecords.filter((record) => getFieldBySuffix<string>(record, 'kind') === 'duo');
    const divineGroups = godRecords.map((god) => {
        const theme = getDivineTheme(god);
        if (!theme) throw new Error(`God record has no authored visual domain: ${god.key}`);
        return {
            god,
            theme,
            boons: boonRecords.filter((boon) => {
                const value = getFieldBySuffix(boon, 'god');
                const references = Array.isArray(value)
                    ? value.filter(isRecordReference)
                    : isRecordReference(value)
                      ? [value]
                      : [];
                return references.some((reference) => `${reference.recordType}:${reference.id}` === god.key);
            }),
        };
    });
    const groupedBoonKeys = new Set(divineGroups.flatMap((group) => group.boons.map((boon) => boon.key)));
    const sharedBoonRecords = sortedRecords.filter(
        (record) =>
            record.recordType !== 'mechanics/god' &&
            (record.recordType !== 'mechanics/boon' || !groupedBoonKeys.has(record.key))
    );

    const ratingByKey = collectionRatings();
    const boonGroups: CollectionGroup[] = divineGroups.map(({ god, theme, boons }) => {
        const overview = collectionRow(god, 'boons', ratingByKey);
        const availability = getFieldBySuffix(god, 'availability') as { rules?: string[] } | undefined;
        return {
            id: theme.slug,
            name: theme.name,
            theme,
            art: overview.art,
            rule: availability?.rules?.join(' ') || overview.summary,
            rows: [overview, ...boons.map((record) => collectionRow(record, 'boons', ratingByKey))],
        };
    });
    if (sharedBoonRecords.length) {
        const rows = sharedBoonRecords.map((record) => collectionRow(record, 'boons', ratingByKey));
        boonGroups.push({
            id: 'shared-rules',
            name: 'Shared combat rules',
            art: rows[0].art,
            rule: 'Status effects and elemental rules that connect more than one god.',
            rows,
        });
    }
    return { divineGroups, sharedBoonRecords, legendaryBoons, duoBoons, boonGroups };
}
