import type { User } from 'discord.js';

import type Dispatcher from '../core/Dispatcher.js';
import { fromSaved, type SavedTrack, type Song } from '../core/Dispatcher.js';
import type { BootstrapClient } from '../core/index.js';

/**
 * The guild's recent playback, newest first.
 *
 * The durable `RecentTrack` table is the record: it survives a restart, where
 * `Dispatcher.history` starts empty (a restored session adds only its current
 * track). The in-memory history is the fallback for a guild with no rows yet.
 * Every surface that answers "what played recently" reads through here, so a
 * viewer and a queuer cannot report different histories.
 */
export async function readRecentPlayback(
    client: BootstrapClient,
    guildId: string,
    player: Dispatcher | undefined,
    limit: number,
    requester: User
): Promise<Song[]> {
    const stored = await client.db.sessions.recent(guildId, limit).catch(() => []);
    if (!stored.length) return (player?.history ?? []).slice(-limit).reverse();

    const tracks: Song[] = [];
    for (const row of stored) {
        try {
            tracks.push(fromSaved(JSON.parse(row.payload) as SavedTrack, requester));
        } catch {
            // One unreadable row must not hide the rest.
        }
    }
    return tracks;
}
