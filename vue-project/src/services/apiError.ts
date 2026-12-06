import type { ApiErrorCode, ApiFieldError } from '../types';

export class ApiError extends Error {
    status: number;
    retryAfter: number | null;
    code: ApiErrorCode;
    field?: string;
    details?: ApiFieldError[];

    constructor(
        message: string,
        status: number,
        retryAfter: number | null = null,
        code: ApiErrorCode = 'internal_error',
        field?: string,
        details?: ApiFieldError[],
    ) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.retryAfter = retryAfter;
        this.code = code;
        this.field = field;
        this.details = details;
    }
}

const codeForStatus = (status: number): ApiErrorCode => {
    switch (status) {
        case 400: return 'bad_request';
        case 401: return 'unauthorized';
        case 403: return 'forbidden';
        case 404: return 'not_found';
        case 409: return 'conflict';
        case 429: return 'rate_limited';
        default: return 'internal_error';
    }
};

const messageForStatus = (status: number): string => {
    switch (status) {
        case 400: return 'Die Anfrage ist ungültig. Bitte überprüfen Sie Ihre Eingaben.';
        case 401: return 'Sie sind nicht angemeldet oder Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.';
        case 403: return 'Sie haben keine Berechtigung für diese Aktion.';
        case 404: return 'Der Datensatz wurde nicht gefunden.';
        case 409: return 'Die Aktion konnte wegen eines Konflikts nicht ausgeführt werden.';
        case 413: return 'Die Datei ist zu groß.';
        case 429: return 'Zu viele Anfragen. Bitte warten Sie einen Moment.';
        default: return `Unerwarteter Fehler (${status}). Bitte versuchen Sie es später erneut.`;
    }
};

const normalizeDetails = (details: unknown): ApiFieldError[] | undefined => {
    if (!Array.isArray(details)) return undefined;
    const result: ApiFieldError[] = [];
    for (const d of details as unknown[]) {
        if (typeof d === 'string') {
            result.push({ message: d });
        } else if (d && typeof d === 'object') {
            const { field, message } = d as { field?: unknown; message?: unknown };
            if (typeof message === 'string') {
                result.push({ field: typeof field === 'string' && field ? field : undefined, message });
            }
        }
    }
    return result.length > 0 ? result : undefined;
};

interface ErrorBody {
    error?: unknown;
    message?: unknown;
    code?: unknown;
    field?: unknown;
    details?: unknown;
}

/** Builds an ApiError from the raw body of a failed response (JSON format of the backend, see backlog #7). */
export function parseApiError(text: string, status: number, retryAfter: number | null = null): ApiError {
    let body: ErrorBody | undefined;
    try {
        const parsed: unknown = text ? JSON.parse(text) : undefined;
        body = parsed && typeof parsed === 'object' ? parsed as ErrorBody : undefined;
    } catch {
        body = undefined;
    }

    if (body) {
        const message = typeof body.error === 'string' && body.error
            ? body.error
            : typeof body.message === 'string' && body.message ? body.message : '';
        if (message) {
            const code = typeof body.code === 'string' && body.code ? body.code as ApiErrorCode : codeForStatus(status);
            const field = typeof body.field === 'string' && body.field ? body.field : undefined;
            return new ApiError(message, status, retryAfter, code, field, normalizeDetails(body.details));
        }
    }

    return new ApiError(messageForStatus(status), status, retryAfter, codeForStatus(status));
}

/** Reads a failed fetch response (also works for blob downloads) and converts it into an ApiError. */
export async function toApiError(response: Response): Promise<ApiError> {
    let text = '';
    try {
        text = await response.text();
    } catch {
        // body not readable
    }
    const retryHeader = response.headers.get('Retry-After');
    const retryAfter = retryHeader ? parseInt(retryHeader, 10) : null;
    return parseApiError(text, response.status, Number.isNaN(retryAfter) ? null : retryAfter);
}

/** User-facing message for any thrown value. */
export function getErrorMessage(error: unknown, fallback = 'Unbekannter Fehler'): string {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string' && error) return error;
    return fallback;
}

export interface FormErrors {
    /** Message per form field (JSON field name of the backend). */
    fields: Record<string, string>;
    /** Messages that are not bound to a specific field. */
    general: string[];
}

/** Splits an error into field-bound messages and general messages for display in forms. */
export function toFormErrors(error: unknown): FormErrors {
    const result: FormErrors = { fields: {}, general: [] };
    if (!(error instanceof ApiError)) {
        result.general.push(getErrorMessage(error));
        return result;
    }

    if (error.details && error.details.length > 0) {
        for (const d of error.details) {
            if (d.field && !result.fields[d.field]) {
                result.fields[d.field] = d.message;
            } else {
                result.general.push(d.message);
            }
        }
    } else if (error.field) {
        result.fields[error.field] = error.message;
    } else {
        result.general.push(error.message);
    }
    return result;
}
