import type { Channel, Guild, User } from 'discord.js';
import type { Track } from 'shoukaku';

import type Dispatcher from '../core/Dispatcher.js';
import type { Song } from '../core/Dispatcher.js';
import type { BootstrapClient } from '../core/index.js';
import { getPlayLimits, type PlayLimits, queueHasRoom } from './PlayLimits.js';
import { parsePlaylistRow } from './PlaylistRows.js';

export type PlaylistQueueResult = {
    /** Tracks accepted into the queue, in stored order. */
    queued: number;
    /** Rows or entries dropped: malformed payload, or no room left. */
    skipped: number;
};

/**
 * Build, admit and queue already-selected playlist tracks, in order. Callers own
 * where the tracks came from and their preconditions; this owns the cap →
 * enqueue → seed → play tail shared by stored loads and the dashboard.
 */
export async function enqueuePlaylistTracks(
    player: Dispatcher,
    requester: User,
    tracks: readonly Track[],
    limits: PlayLimits
): Promise<PlaylistQueueResult> {
    const queued: Song[] = [];
    let skipped = 0;
    for (const track of tracks) {
        if (!queueHasRoom(player, limits)) {
            skipped += 1;
            continue;
        }
        const song = player.buildTrack(track, requester);
        player.enqueue(song, false, false);
        queued.push(song);
    }
    player.seedPlaylist(queued);
    await player.isPlaying();
    return { queued: queued.length, skipped };
}

/**
 * Queue every track stored in a playlist's rows, in order.
 *
 * `load` and `playlist load` carried the same create-player → limits → rows →
 * cap → enqueue → seed → play pipeline written twice, and the copies drifted:
 * one validated the voice channel before handing it to `queue.create`, the
 * other passed whatever the context held. The pipeline lives here so a queue
 * cap or seeding change is one edit. Callers keep their own preconditions
 * (playlist lookup, voice-channel check, empty-playlist reply) and wording.
 */
export async function enqueueStoredPlaylist(
    client: BootstrapClient,
    guild: Guild,
    voice: Channel | null,
    textChannel: Channel | null,
    requester: User,
    rows: readonly { track: string }[]
): Promise<PlaylistQueueResult> {
    let player = client.queue.get(guild.id);
    if (!player || player.isStale) player = await client.queue.create(guild, voice, textChannel);
    const limits = await getPlayLimits(client, guild.id);

    const tracks: Track[] = [];
    let skipped = 0;
    for (const row of rows) {
        const entries = parsePlaylistRow(row.track);
        if (!entries) {
            skipped += 1;
            continue;
        }
        tracks.push(...entries);
    }

    const queued = await enqueuePlaylistTracks(player, requester, tracks, limits);
    return { queued: queued.queued, skipped: skipped + queued.skipped };
}
