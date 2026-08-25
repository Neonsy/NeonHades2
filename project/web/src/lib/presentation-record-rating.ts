import { getContentRecords, getFieldBySuffix, type PublicationRecord } from './publication';
import { cleanReaderText } from './presentation-reader-text';
import { isObject, isReference } from './presentation-value-formatting';

export type RecordRating = {
    rating: string;
    reason: string;
    recommendation: string;
    limitation: string;
    fallback: string;
    switchCondition: string;
};

let ratings: Map<string, RecordRating> | undefined;

/** Read published editorial guidance without deriving a new rating from related records. */
export function recordRating(record: PublicationRecord): RecordRating | undefined {
    if (!ratings) {
        ratings = new Map();
        for (const candidate of getContentRecords()) {
            const context = getFieldBySuffix(candidate, 'subject-context');
            const subject = isObject(context) && isReference(context.subject) ? context.subject : undefined;
            const guidance =
                getFieldBySuffix(candidate, 'rating-guidance') ??
                getFieldBySuffix(candidate, 'rating-choice-guidance') ??
                getFieldBySuffix(candidate, 'reason-prerequisites-limitation') ??
                getFieldBySuffix(candidate, 'leveling-priority');
            if (!isObject(guidance)) continue;
            const value = getFieldBySuffix(candidate, 'rating') ?? guidance.rating ?? guidance.priority;
            if (typeof value !== 'string' || !/^[SABCD]$/u.test(value)) continue;
            const text = (key: string): string =>
                typeof guidance[key] === 'string' ? cleanReaderText(guidance[key]) : '';
            const rating = {
                rating: value,
                reason: text('reason'),
                recommendation: text('recommendation'),
                limitation: text('limitation'),
                fallback: text('fallback'),
                switchCondition: text('switchWhenInactive'),
            };
            ratings.set(candidate.key, rating);
            if (subject) ratings.set(`${subject.recordType}:${subject.id}`, rating);
        }
    }
    return ratings.get(record.key);
}
