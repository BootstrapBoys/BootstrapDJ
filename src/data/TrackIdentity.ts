import type { Track } from 'shoukaku';

import type { Song } from '../core/Dispatcher.js';

export function normalizeAuthor(value?: string): string {
    return (value ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * The stable part of a track's identity: its URI, else `source:id`. `encoded`
 * is deliberately absent because it is not stable across searches, so storage
 * must not persist it. Null means the payload has no stable identity.
 */
export function stableTrackKey(track: unknown): string | null {
    const info = (
        track as { info?: { uri?: unknown; identifier?: unknown; sourceName?: unknown } } | null
    )?.info;
    if (typeof info?.uri === 'string' && info.uri) return info.uri;
    if (
        typeof info?.identifier === 'string' &&
        info.identifier &&
        typeof info.sourceName === 'string' &&
        info.sourceName
    ) {
        return `${info.sourceName}:${info.identifier}`;
    }
    return null;
}

/** URI is stable across re-searches; `encoded` is a reader's last resort. */
export function trackKey(track: Song | Track): string {
    return stableTrackKey(track) ?? track?.encoded ?? '';
}

/**
 * The key a stored row is matched with: the reader's key, or null when the
 * track has neither a stable identity nor an `encoded` payload.
 */
export function matchTrackKey(track: unknown): string | null {
    const key = trackKey(track as Song | Track);
    return key.length > 0 ? key : null;
}

/** Cross-source identity for the same recording. */
export function trackSignature(track: Song | Track): string {
    const info = track?.info;
    const title = (info?.title ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
    const author = normalizeAuthor(info?.author);
    return title && author ? `${title}|${author}` : '';
}
