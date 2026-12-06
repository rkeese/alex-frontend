import { describe, it, expect } from 'vitest';
import { ApiError, parseApiError, toApiError, toFormErrors } from '../apiError';

describe('parseApiError', () => {
    it('uses the message, code and field of the backend error format', () => {
        const err = parseApiError(JSON.stringify({
            error: 'Diese Mitgliedsnummer ist in diesem Verein bereits vergeben.',
            code: 'duplicate',
            field: 'member_number',
        }), 409);

        expect(err).toBeInstanceOf(ApiError);
        expect(err.message).toBe('Diese Mitgliedsnummer ist in diesem Verein bereits vergeben.');
        expect(err.message).not.toContain('409');
        expect(err.status).toBe(409);
        expect(err.code).toBe('duplicate');
        expect(err.field).toBe('member_number');
    });

    it('normalizes legacy string details and object details', () => {
        expect(parseApiError(JSON.stringify({ error: 'x', code: 'validation_error', details: ['A fehlt'] }), 400).details)
            .toEqual([{ field: undefined, message: 'A fehlt' }]);
        expect(parseApiError(JSON.stringify({ error: 'x', code: 'validation_error', details: [{ field: 'iban', message: 'IBAN ungültig' }] }), 400).details)
            .toEqual([{ field: 'iban', message: 'IBAN ungültig' }]);
    });

    it('falls back to a German message instead of raw non-JSON bodies', () => {
        const err = parseApiError('ERROR: new row violates check constraint (SQLSTATE 23514)', 500);
        expect(err.message).not.toContain('SQLSTATE');
        expect(err.code).toBe('internal_error');
        expect(parseApiError('', 403).code).toBe('forbidden');
    });
});

describe('toApiError', () => {
    it('reads the JSON error body of failed requests and the Retry-After header', async () => {
        const response = new Response(JSON.stringify({ error: 'Zu viele Anfragen.', code: 'rate_limited' }), {
            status: 429,
            headers: { 'Retry-After': '30' },
        });
        const err = await toApiError(response);
        expect(err.message).toBe('Zu viele Anfragen.');
        expect(err.retryAfter).toBe(30);
    });
});

describe('toFormErrors', () => {
    it('maps details to fields and keeps entries without field as general messages', () => {
        const err = new ApiError('Bitte überprüfen Sie Ihre Eingaben.', 400, null, 'validation_error', undefined, [
            { field: 'first_name', message: 'Vorname ist ein Pflichtfeld.' },
            { message: 'Allgemeiner Fehler.' },
        ]);
        expect(toFormErrors(err)).toEqual({
            fields: { first_name: 'Vorname ist ein Pflichtfeld.' },
            general: ['Allgemeiner Fehler.'],
        });
    });

    it('binds a single-field error to that field', () => {
        const err = new ApiError('Ungültige IBAN.', 400, null, 'invalid_value', 'iban');
        expect(toFormErrors(err)).toEqual({ fields: { iban: 'Ungültige IBAN.' }, general: [] });
    });

    it('treats non-API errors as general messages', () => {
        expect(toFormErrors(new Error('Netzwerkfehler'))).toEqual({ fields: {}, general: ['Netzwerkfehler'] });
    });
});
