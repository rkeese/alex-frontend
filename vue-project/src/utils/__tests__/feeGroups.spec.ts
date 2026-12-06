import { describe, it, expect } from 'vitest';
import type { FeeGroup } from '@/types';
import { ageOn, suggestFeeGroup } from '../feeGroups';

const group = (id: string, min: number | null, max: number | null, active = true): FeeGroup => ({
    id, name: id, description: null, amount: 0, assignment: '1_ideel',
    min_age: min, max_age: max, is_active: active, sort_order: 0,
});

const groups = [
    group('schueler', 12, 16),
    group('junioren', 17, 25),
    group('erwachsene', 26, null),
    group('ehepaare', null, null),
];

const referenceDate = new Date(2027, 2, 15); // 15.03.2027

describe('ageOn', () => {
    it('counts full years and respects the birthday', () => {
        expect(ageOn('2011-03-15', referenceDate)).toBe(16);
        expect(ageOn('2011-03-16', referenceDate)).toBe(15);
        expect(ageOn('', referenceDate)).toBeNull();
        expect(ageOn('kein-datum', referenceDate)).toBeNull();
    });
});

describe('suggestFeeGroup', () => {
    it('suggests the group matching the age at the boundaries', () => {
        expect(suggestFeeGroup(groups, '2011-03-15', referenceDate)?.id).toBe('schueler'); // 16
        expect(suggestFeeGroup(groups, '2010-03-15', referenceDate)?.id).toBe('junioren'); // 17
        expect(suggestFeeGroup(groups, '2001-03-15', referenceDate)?.id).toBe('erwachsene'); // 26, open upper bound
    });

    it('never suggests groups without age bounds, inactive groups, or for ages outside all ranges', () => {
        expect(suggestFeeGroup(groups, '2020-01-01', referenceDate)).toBeUndefined(); // 7 years
        expect(suggestFeeGroup([group('alt', 12, 16, false)], '2011-03-15', referenceDate)).toBeUndefined();
        expect(suggestFeeGroup([group('ehepaare', null, null)], '1980-01-01', referenceDate)).toBeUndefined();
    });
});
