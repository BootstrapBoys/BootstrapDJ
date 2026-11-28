import { Song } from '../core/Dispatcher.js';

export type SortDirection = 'asc' | 'desc';

/** Stable identity used by queue tools; mirrors the dispatcher's dedupe rules. */
export function trackIdentity(track: Song): string {
    const info = track?.info;
    if (info?.uri) return info.uri;
    if (info?.identifier && info?.sourceName) return `${info.sourceName}:${info.identifier}`;
    return track?.encoded ?? JSON.stringify(info?.title ?? '') + (info?.author ?? '');
}

export function requesterId(track: Song): string {
    const requester = track.info?.requester as { id?: string } | undefined;
    return requester?.id ?? 'unknown';
}

type SortFieldSpec = {
    label: string;
    extract: (track: Song) => string | number;
};

/**
 * The one sortable-field table: the `SortField` union, the extractor and the `/sort`
 * choices all derive from it, so adding a field is a single row.
 */
export const SORT_FIELDS = {
    title: { label: 'Title', extract: (track: Song) => track.info?.title ?? '' },
    author: { label: 'Author', extract: (track: Song) => track.info?.author ?? '' },
    duration: { label: 'Duration', extract: (track: Song) => track.info?.length ?? 0 },
    requester: { label: 'Requester', extract: requesterId },
} satisfies Record<string, SortFieldSpec>;

export type SortField = keyof typeof SORT_FIELDS;

/** True only for fields the table declares, so callers never cast their input. */
export function isSortField(value: string | null | undefined): value is SortField {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SORT_FIELDS, value);
}

/** Stable sort; current order is preserved for equal keys. */
export function sortQueue(queue: Song[], field: SortField, direction: SortDirection): Song[] {
    const sign = direction === 'asc' ? 1 : -1;
    const { extract } = SORT_FIELDS[field];
    return queue
        .map((track, index) => ({ track, index }))
        .sort((left, right) => {
            const a = extract(left.track);
            const b = extract(right.track);
            const result =
                typeof a === 'number' && typeof b === 'number'
                    ? a - b
                    : String(a).localeCompare(String(b), undefined, { sensitivity: 'base' });
            return result === 0 ? left.index - right.index : result * sign;
        })
        .map(entry => entry.track);
}

export function dedupeQueue(queue: Song[]): Song[] {
    const seen = new Set<string>();
    return queue.filter(track => {
        const key = trackIdentity(track);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/** Accepts 30s, 01:30, 1h 2m 3s, or plain seconds. */
export function parseTime(input: string): number | null {
    const value = input.trim().toLowerCase();
    if (!value) return null;
    if (/^\d+(?:\.\d+)?$/.test(value)) return Math.round(Number(value) * 1000);
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(value)) {
        const parts = value.split(':').map(Number);
        const seconds = parts.reduce((total, part) => total * 60 + part, 0);
        return seconds * 1000;
    }
    const matches = [...value.matchAll(/(\d+(?:\.\d+)?)\s*(h|m|s)/g)];
    if (!matches.length) return null;
    let ms = 0;
    for (const match of matches) {
        const amount = Number(match[1]);
        if (match[2] === 'h') ms += amount * 3_600_000;
        if (match[2] === 'm') ms += amount * 60_000;
        if (match[2] === 's') ms += amount * 1000;
    }
    return Math.round(ms);
}

export function removeRange(queue: Song[], from: number, to: number): Song[] {
    const start = Math.max(0, from - 1);
    const end = Math.min(queue.length, to);
    if (start >= end) return [];
    return queue.splice(start, end - start);
}

export function requesterFilter(queue: Song[], userId: string): Song[] {
    return queue.filter(track => requesterId(track) === userId);
}
