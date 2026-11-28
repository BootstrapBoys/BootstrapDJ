import type { Track } from 'shoukaku';

/**
 * The entries one stored `Song.track` row holds. Rows written before the
 * per-track fix keep a whole playlist array in one row, so a row is either a
 * single track or a legacy array of them. Malformed JSON answers null.
 */
export function parsePlaylistRow(track: string): Track[] | null {
    try {
        const parsed: unknown = JSON.parse(track);
        return (Array.isArray(parsed) ? parsed : [parsed]) as Track[];
    } catch {
        return null;
    }
}
