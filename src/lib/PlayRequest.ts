import type { User } from 'discord.js';
import { type LavalinkResponse, LoadType, type Track } from 'shoukaku';

import type { BootstrapClient, Context, Dispatcher, Song } from '../core/index.js';
import { checkTrack, getPlayLimits, type PlayLimits } from './PlayLimits.js';
import { tr } from './i18nContext.js';
import { resolvePlayer } from './PlayerResolver.js';
import { rejectBlacklistedRequester } from './SongBlacklist.js';
import { searchTracks, tracksFromResult } from './TrackSearch.js';

export type PlayMode = 'queue' | 'next';

/** How much of a searched playlist a request accepts. */
export type PlaylistPolicy = {
    /** Refuse a playlist response longer than this; omit to accept any length. */
    playlistSizeLimit?: number;
    /** Take at most this many playlist tracks; 0 or omitted takes all of them. */
    playlistTrackLimit?: number;
    /** Stop once the playlist's accumulated duration would pass this many seconds. */
    playlistLengthLimit?: number;
};

/** A Lavalink response that resolved to something playable. */
export type PlayTracks = {
    /** Tracks the request may queue, already capped. */
    tracks: Track[];
    /** A playlist response seeds autoplay lanes and counts as one batch. */
    playlist: boolean;
    /** Playlist tracks the duration budget left out, so callers can report it. */
    droppedByLength: number;
};

export type PlaySelection =
    | ({ ok: true } & PlayTracks)
    | { ok: false; reason: 'loadError'; error: { cause?: string; message?: string } }
    | { ok: false; reason: 'empty' }
    | { ok: false; reason: 'playlistTooLong'; max: number };

/**
 * Validate one Lavalink response and select the tracks a play request may queue.
 *
 * This runs before the caller touches player state, so a rejected request cannot
 * disturb a browser-only session or an existing queue. Callers keep their own
 * wording for each reason; the load-type dispatch, playlist cap and duration
 * budget live here.
 */
export function resolvePlayTracks(
    response: LavalinkResponse,
    policy: PlaylistPolicy = {}
): PlaySelection {
    if (response.loadType === LoadType.ERROR) {
        const exception = response.data as { message?: string; cause?: string };
        return {
            ok: false,
            reason: 'loadError',
            error: { cause: exception?.cause, message: exception?.message },
        };
    }
    if (response.loadType === LoadType.EMPTY) return { ok: false, reason: 'empty' };

    const { playlistSizeLimit, playlistTrackLimit, playlistLengthLimit } = policy;
    if (
        response.loadType === LoadType.PLAYLIST &&
        playlistSizeLimit !== undefined &&
        response.data.tracks.length > playlistSizeLimit
    ) {
        return { ok: false, reason: 'playlistTooLong', max: playlistSizeLimit };
    }

    const playlist = response.loadType === LoadType.PLAYLIST;
    let tracks = tracksFromResult(response);
    if (!playlist) {
        // A track URL and a search both queue one track: the first result.
        const first = tracks[0];
        return first
            ? { ok: true, tracks: [first], playlist: false, droppedByLength: 0 }
            : { ok: false, reason: 'empty' };
    }
    if (playlistTrackLimit) tracks = tracks.slice(0, playlistTrackLimit);
    const offered = tracks.length;
    if (playlistLengthLimit && playlistLengthLimit > 0) {
        let total = 0;
        const fitting: Track[] = [];
        for (const track of tracks) {
            const length = track.info.isStream ? 0 : track.info.length;
            if (total + length > playlistLengthLimit * 1000) break;
            total += length;
            fitting.push(track);
        }
        tracks = fitting;
    }
    return { ok: true, tracks, playlist: true, droppedByLength: offered - tracks.length };
}

export type QueueTracksOptions = {
    mode: PlayMode;
    limits: PlayLimits;
    /** Locale for the `checkTrack` refusal copy; omitted uses the bot language. */
    language?: string;
    /** Count the songs accepted in this batch against the queue and user caps. */
    countBatch?: boolean;
    /** Seed autoplay lanes from an accepted playlist batch. */
    seedPlaylist?: boolean;
};

export type QueueTracksResult = {
    /** Songs the request queued, in their final order. */
    accepted: Song[];
    /** Candidates `checkTrack` refused. */
    rejected: number;
    /** The refusal copy for a single-track request, or null. */
    rejection: string | null;
};

/**
 * Build, admit and queue the tracks `resolvePlayTracks` selected. `queue` appends
 * to the tail; `next` fronts the batch while keeping the playlist's own order.
 */
export function queuePlayTracks(
    player: Dispatcher,
    requester: User,
    selection: PlayTracks,
    options: QueueTracksOptions
): QueueTracksResult {
    const { mode, limits, language, countBatch = false, seedPlaylist = false } = options;
    const accepted: Song[] = [];
    const result: QueueTracksResult = { accepted, rejected: 0, rejection: null };

    if (!selection.playlist) {
        const first = selection.tracks[0];
        if (!first) return result;
        const song = player.buildTrack(first, requester);
        const rejection = checkTrack(player, song, requester.id, limits, [], language);
        if (rejection) {
            result.rejected = 1;
            result.rejection = rejection;
            return result;
        }
        if (mode === 'next') player.enqueueNext(song);
        else player.enqueue(song);
        accepted.push(song);
        return result;
    }

    for (const track of selection.tracks) {
        const song = player.buildTrack(track, requester);
        const pending = countBatch ? accepted : [];
        if (checkTrack(player, song, requester.id, limits, pending, language)) {
            result.rejected += 1;
            continue;
        }
        accepted.push(song);
        if (mode === 'queue') player.enqueue(song, false, false);
    }
    if (mode === 'next') {
        // enqueueNext unshifts; reverse the batch so the playlist keeps
        // its original order at the front of the queue.
        for (let index = accepted.length - 1; index >= 0; index--) {
            player.enqueueNext(accepted[index], true, false);
        }
    }
    if (seedPlaylist && accepted.length) player.seedPlaylist(accepted);
    return result;
}

/**
 * Resolve and enqueue a /play or /playnext request. Both commands share the
 * Lavalink search, playlist limits, rejection wording and response lifetime;
 * only the insertion direction and a few labels differ.
 */
export async function runPlayRequest(
    client: BootstrapClient,
    ctx: Context,
    args: string[],
    mode: PlayMode
): Promise<void> {
    const query = args.join(' ');
    const guild = ctx.guild;
    const author = ctx.author;
    if (!guild || !author) return;

    if (await rejectBlacklistedRequester(client, ctx)) return;

    const guildSettings: Record<string, string> = await client.db
        .getGuildSettings(guild.id)
        .catch(() => ({}));
    const dashboardPriority = (guildSettings.dashboardvoicepriority ?? 'true') !== 'false';

    const vc = ctx.voiceChannel;
    if (!client.queue.hasNode) {
        await ctx.sendMessage({
            embeds: [
                client.embed().setColor(client.color.red).setDescription(tr(ctx, 'errors:noNode')),
            ],
        });
        return;
    }
    let player = await resolvePlayer(
        client,
        guild.id,
        vc,
        guild.channels?.cache?.get(ctx.channelId) ?? null
    );

    const limits = await getPlayLimits(client, guild.id);
    const result = await searchTracks(client, ctx, query, guildSettings);
    const embed = client.embed();
    const destination =
        mode === 'next'
            ? tr(ctx, 'commands:core.destinationNext')
            : tr(ctx, 'commands:core.destinationQueue');

    // The node precondition was checked above, so a failure here is the request.
    if (!result.ok) {
        await ctx.sendMessage({
            embeds: [
                embed.setColor(client.color.red).setDescription(tr(ctx, 'errors:searchFailed')),
            ],
        });
        return;
    }
    const res = result.response;

    const selection = resolvePlayTracks(res, {
        playlistSizeLimit: client.config.maxPlaylistSize,
        playlistTrackLimit: limits.maxPlaylistTracks,
        playlistLengthLimit: limits.maxPlaylistLength,
    });
    if (!selection.ok) {
        if (selection.reason === 'loadError') {
            const detail = selection.error.cause || selection.error.message || 'unknown';
            client.logger.error(`Lavalink load error for ${query}: ${detail}`);
            await ctx.sendMessage({
                embeds: [
                    embed.setColor(client.color.red).setDescription(tr(ctx, 'errors:loadFailed')),
                ],
            });
            return;
        }
        if (selection.reason === 'playlistTooLong') {
            await ctx.sendMessage({
                embeds: [
                    embed.setColor(client.color.red).setDescription(
                        tr(ctx, 'errors:playlistTooLong', {
                            max: selection.max,
                        })
                    ),
                ],
            });
            return;
        }
        await ctx.sendMessage({
            embeds: [embed.setColor(client.color.red).setDescription(tr(ctx, 'errors:noResults'))],
        });
        return;
    }

    // Only take over a browser-only session after the request resolves to
    // something playable. An invalid search must not wipe the browser queue.
    if (player?.dashboardMode && dashboardPriority && vc && player.voiceId !== vc.id) {
        await player.destroyAndWait();
        player = undefined;
    }
    if (!player) player = await client.queue.create(guild, vc, ctx.channel);
    if (player.dashboardMode) player.dashboardMode = false;

    const queued = queuePlayTracks(player, author, selection, {
        mode,
        limits,
        language: ctx.locale,
        countBatch: mode === 'next',
        seedPlaylist: mode === 'queue',
    });

    if (!selection.playlist) {
        if (queued.rejection) {
            await ctx.sendMessage({
                embeds: [embed.setColor(client.color.red).setDescription(queued.rejection)],
            });
            return;
        }
        const [track] = queued.accepted;
        if (!track) {
            await ctx.sendMessage({
                embeds: [
                    embed.setColor(client.color.red).setDescription(tr(ctx, 'errors:noResults')),
                ],
            });
            return;
        }
        await player.isPlaying();
        await ctx.sendMessage({
            embeds: [
                embed.setColor(client.color.main).setDescription(
                    tr(ctx, 'commands:core.addedTrack', {
                        title: track.info.title,
                        uri: track.info.uri ?? '',
                        destination,
                    })
                ),
            ],
        });
        return;
    }

    void player.persist();
    await player.isPlaying();
    await ctx.sendMessage({
        embeds: [
            embed.setColor(client.color.main).setDescription(
                tr(ctx, 'commands:core.addedPlaylist', {
                    count: queued.accepted.length,
                    destination,
                })
            ),
        ],
    });
}
