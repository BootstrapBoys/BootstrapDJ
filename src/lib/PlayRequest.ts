import type { Song } from '../core/Dispatcher.js';
import type { BootstrapClient, Context } from '../core/index.js';
import { LoadType } from 'shoukaku';

import { checkTrack, getPlayLimits } from './PlayLimits.js';
import { tr } from './i18nContext.js';
import { resolvePlayer } from './PlayerResolver.js';
import { rejectBlacklistedRequester } from './SongBlacklist.js';
import { resolveSearchEngine } from './SearchEngine.js';

export type PlayMode = 'queue' | 'next';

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
    const searchEngine = await resolveSearchEngine(client, ctx, guildSettings);
    const res = await client.queue.search(query, searchEngine);
    const embed = client.embed();
    const destination =
        mode === 'next'
            ? tr(ctx, 'commands:core.destinationNext')
            : tr(ctx, 'commands:core.destinationQueue');

    if (!res) {
        await ctx.sendMessage({
            embeds: [
                embed.setColor(client.color.red).setDescription(tr(ctx, 'errors:searchFailed')),
            ],
        });
        return;
    }

    if (res.loadType === LoadType.ERROR) {
        const exception = res.data as {
            message?: string;
            severity?: string;
            cause?: string;
        };
        const detail = exception?.cause || exception?.message || 'unknown';
        client.logger.error(`Lavalink load error for ${query}: ${detail}`);
        await ctx.sendMessage({
            embeds: [embed.setColor(client.color.red).setDescription(tr(ctx, 'errors:loadFailed'))],
        });
        return;
    }
    if (res.loadType === LoadType.EMPTY) {
        await ctx.sendMessage({
            embeds: [embed.setColor(client.color.red).setDescription(tr(ctx, 'errors:noResults'))],
        });
        return;
    }
    if (res.loadType === LoadType.SEARCH && !res.data[0]) {
        await ctx.sendMessage({
            embeds: [embed.setColor(client.color.red).setDescription(tr(ctx, 'errors:noResults'))],
        });
        return;
    }
    if (
        res.loadType === LoadType.PLAYLIST &&
        res.data.tracks.length > client.config.maxPlaylistSize
    ) {
        await ctx.sendMessage({
            embeds: [
                embed.setColor(client.color.red).setDescription(
                    tr(ctx, 'errors:playlistTooLong', {
                        max: client.config.maxPlaylistSize,
                    })
                ),
            ],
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

    switch (res.loadType) {
        case LoadType.TRACK: {
            const track = player.buildTrack(res.data, author);
            const rejected = checkTrack(player, track, author.id, limits, [], ctx.locale);
            if (rejected) {
                await ctx.sendMessage({
                    embeds: [embed.setColor(client.color.red).setDescription(rejected)],
                });
                return;
            }
            if (mode === 'next') player.enqueueNext(track);
            else player.enqueue(track);
            await player.isPlaying();
            await ctx.sendMessage({
                embeds: [
                    embed.setColor(client.color.main).setDescription(
                        tr(ctx, 'commands:core.addedTrack', {
                            title: res.data.info.title,
                            uri: res.data.info.uri ?? '',
                            destination,
                        })
                    ),
                ],
            });
            return;
        }
        case LoadType.PLAYLIST: {
            const accepted: Song[] = [];
            let playlistDuration = 0;
            for (const track of res.data.tracks.slice(0, limits.maxPlaylistTracks || undefined)) {
                const trackLength = track.info.isStream ? 0 : track.info.length;
                if (
                    limits.maxPlaylistLength > 0 &&
                    playlistDuration + trackLength > limits.maxPlaylistLength * 1000
                ) {
                    break;
                }
                playlistDuration += trackLength;
                const pl = player.buildTrack(track, author);
                const pending = mode === 'next' ? accepted : [];
                const rejected = checkTrack(player, pl, author.id, limits, pending, ctx.locale);
                if (rejected) continue;
                accepted.push(pl);
                if (mode === 'queue') player.enqueue(pl, false, false);
            }
            if (mode === 'next') {
                // enqueueNext unshifts; reverse the batch so the playlist keeps
                // its original order at the front of the queue.
                for (let index = accepted.length - 1; index >= 0; index--) {
                    player.enqueueNext(accepted[index], true, false);
                }
            }
            if (mode === 'queue') player.seedPlaylist(accepted);
            void player.persist();
            await player.isPlaying();
            await ctx.sendMessage({
                embeds: [
                    embed.setColor(client.color.main).setDescription(
                        tr(ctx, 'commands:core.addedPlaylist', {
                            count: accepted.length,
                            destination,
                        })
                    ),
                ],
            });
            return;
        }
        case LoadType.SEARCH: {
            const first = res.data[0];
            if (!first) {
                await ctx.sendMessage({
                    embeds: [
                        embed
                            .setColor(client.color.red)
                            .setDescription(tr(ctx, 'errors:noResults')),
                    ],
                });
                return;
            }
            const track = player.buildTrack(first, author);
            const rejected = checkTrack(player, track, author.id, limits, [], ctx.locale);
            if (rejected) {
                await ctx.sendMessage({
                    embeds: [embed.setColor(client.color.red).setDescription(rejected)],
                });
                return;
            }
            if (mode === 'next') player.enqueueNext(track);
            else player.enqueue(track);
            await player.isPlaying();
            await ctx.sendMessage({
                embeds: [
                    embed.setColor(client.color.main).setDescription(
                        tr(ctx, 'commands:core.addedTrack', {
                            title: first.info.title,
                            uri: first.info.uri ?? '',
                            destination,
                        })
                    ),
                ],
            });
            return;
        }
    }
}
