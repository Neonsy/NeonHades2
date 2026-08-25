import type { CollectionRow } from './rows';

export type PeekBody = CollectionRow['needs'];
export type PeekBodies = Map<string, { id: string; needs: PeekBody }>;
export const peekBodyKey = (needs: PeekBody): string =>
    JSON.stringify([
        needs.rules,
        needs.groups.map((group) => group.map((record) => record.key)),
        needs.records.map((record) => record.key),
    ]);

export const collectionPeekBodies = (rows: CollectionRow[]): PeekBodies => {
    const bodies: PeekBodies = new Map();
    for (const row of rows) {
        const needs = [
            row.needs,
            ...row.cells.flatMap((cell) =>
                cell.records?.length ? [{ rules: [], groups: [], records: cell.records }] : []
            ),
        ];
        for (const body of needs) {
            if (!body.rules.length && !body.groups.length && !body.records.length) continue;
            const key = peekBodyKey(body);
            if (!bodies.has(key)) bodies.set(key, { id: `collection-peek-${bodies.size}`, needs: body });
        }
    }
    return bodies;
};
