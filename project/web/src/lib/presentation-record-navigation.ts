import { buildCollectionGroups, collectionRow, type CollectionGroup } from './collection-view-model/rows';
import {
    getContentRecords,
    getFieldBySuffix,
    getRecord,
    getRecordLinkLabel,
    getRecordName,
    getReferencePage,
    isReaderFacingRecord,
    recordTypeLabel,
    slugify,
    type PublicationRecord,
} from './publication';
import { collectReferences } from './presentation-value-formatting';

const collectionGroups = new Map<string, CollectionGroup[]>();

export function recordNavigation(record: PublicationRecord, god?: PublicationRecord) {
    const page = getReferencePage(record);
    const slug = page?.id.split('/')[1];
    const collectionHref = slug ? `/knowledge/${slug}/` : '/knowledge/';
    const family = getContentRecords()
        .filter((candidate) => candidate.recordType === record.recordType && isReaderFacingRecord(candidate))
        .sort((a, b) => getRecordLinkLabel(a).localeCompare(getRecordLinkLabel(b)));
    let group: CollectionGroup | undefined;
    if (page && slug && slug !== 'boons') {
        if (!collectionGroups.has(page.id)) {
            const records = page.recordKeys.flatMap((key) => {
                const candidate = getRecord(key);
                return candidate && isReaderFacingRecord(candidate) && candidate.public?.presentation === 'detail'
                    ? [candidate]
                    : [];
            });
            collectionGroups.set(page.id, buildCollectionGroups(slug, records));
        }
        group = collectionGroups
            .get(page.id)
            ?.find((candidate) => candidate.rows.some((row) => row.record.key === record.key));
    }
    const related =
        god && record.recordType === 'mechanics/boon'
            ? family.filter((candidate) =>
                  collectReferences(getFieldBySuffix(candidate, 'god') ?? null).some(
                      (giver) => `${giver.recordType}:${giver.id}` === god.key
                  )
              )
            : group?.rows.map((row) => row.record);
    const candidates = [...(related ?? family)].sort((a, b) =>
        getRecordLinkLabel(a).localeCompare(getRecordLinkLabel(b))
    );
    const currentIndex = candidates.findIndex((candidate) => candidate.key === record.key);
    const others = candidates.filter((candidate) => candidate.key !== record.key);
    const start = Math.max(0, Math.min(currentIndex - 3, others.length - 6));
    const siblings = others.slice(start, start + 6);
    const groupName = god && record.recordType === 'mechanics/boon' ? getRecordName(god) : group?.name;
    const parent = groupName && groupName !== recordTypeLabel(record.recordType) ? groupName : undefined;
    return {
        parent,
        groupHref: `${collectionHref}${god && record.recordType === 'mechanics/boon' ? `#${slugify(getRecordName(god))}` : group ? `#${group.id}` : ''}`,
        siblingTitle:
            god && record.recordType === 'mechanics/boon'
                ? `${getRecordName(god)}'s other Boons`
                : groupName || page?.title || recordTypeLabel(record.recordType),
        hasMore: others.length > siblings.length,
        siblings: siblings.map((sibling) => ({
            record: sibling,
            detail:
                record.recordType === 'mechanics/boon'
                    ? collectionRow(sibling, 'boons', new Map()).cells.find((cell) => cell.label === 'Slot')?.text
                    : undefined,
        })),
    };
}
