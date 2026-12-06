import type { FeeGroup } from '../types';

/** Age in full years at the reference date, or null for an invalid birth date (YYYY-MM-DD). */
export function ageOn(birthDate: string | undefined | null, referenceDate: Date = new Date()): number | null {
    if (!birthDate) return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;

    let age = referenceDate.getFullYear() - year;
    const refMonth = referenceDate.getMonth() + 1;
    if (refMonth < month || (refMonth === month && referenceDate.getDate() < day)) {
        age--;
    }
    return age >= 0 ? age : null;
}

/**
 * First active fee group whose age range contains the member's age.
 * Empty bounds are open; groups without any age bounds (e.g. married couples) are never suggested.
 */
export function suggestFeeGroup(
    groups: FeeGroup[],
    birthDate: string | undefined | null,
    referenceDate: Date = new Date(),
): FeeGroup | undefined {
    const age = ageOn(birthDate, referenceDate);
    if (age === null) return undefined;
    return groups.find(g =>
        g.is_active
        && (g.min_age !== null || g.max_age !== null)
        && (g.min_age === null || g.min_age <= age)
        && (g.max_age === null || age <= g.max_age),
    );
}

export const formatEuro = (value: number | null | undefined): string =>
    new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(value ?? 0);

export const feeAssignmentOptions = [
    { label: 'Ideeller Bereich', value: '1_ideel' },
    { label: 'Vermögensverwaltung', value: '2_vermoegen' },
    { label: 'Zweckbetrieb', value: '3_zweckbetrieb' },
    { label: 'Wirtschaftl. Geschäftsbetrieb', value: '4_wirtschaft' },
    { label: 'Sammelposten', value: '9_sammelposten' },
];
