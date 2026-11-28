import { type LavalinkResponse, LoadType, type Track } from 'shoukaku';

import type { BootstrapClient, Context } from '../core/index.js';
import { resolveSearchEngine } from './SearchEngine.js';

/** Why a query produced no Lavalink payload. */
export type SearchFailure = 'noNode' | 'searchFailed';

export type SearchOutcome =
    { ok: true; response: LavalinkResponse } | { ok: false; reason: SearchFailure };

export type TrackListOptions = {
    /** Keep at most this many hits from a SEARCH response; a URL is unaffected. */
    searchLimit?: number;
};

/**
 * One query path for every command: the node precondition, the guild's engine
 * and the null translation live here. `Queue.search` answers null for both an
 * outage and a failed request, so the node is checked before searching and the
 * caller only chooses its wording.
 */
export async function searchTracks(
    client: BootstrapClient,
    ctx: Context,
    query: string,
    settings?: Record<string, string>
): Promise<SearchOutcome> {
    if (!client.queue.hasNode) return { ok: false, reason: 'noNode' };
    const response = await client.queue.search(
        query,
        await resolveSearchEngine(client, ctx, settings)
    );
    if (!response) return { ok: false, reason: 'searchFailed' };
    return { ok: true, response };
}

/**
 * Tracks from any Lavalink load result, so a caller decides its caps but not how
 * a `LoadType` maps to a list. `Utils.firstTrack` stays the single-track reader.
 */
export function tracksFromResult(
    response: LavalinkResponse,
    options: TrackListOptions = {}
): Track[] {
    switch (response.loadType) {
        case LoadType.TRACK:
            return [response.data];
        case LoadType.PLAYLIST:
            return response.data.tracks;
        case LoadType.SEARCH:
            return options.searchLimit === undefined
                ? response.data
                : response.data.slice(0, options.searchLimit);
        default:
            return [];
    }
}
