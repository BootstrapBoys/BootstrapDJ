import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { checkTrack, getPlayLimits } from '../../lib/PlayLimits.js';
import { searchTracks, tracksFromResult } from '../../lib/TrackSearch.js';

export default defineMusicCommand({
    name: 'playleave',
    description: {
        content: 'Plays a request and leaves voice when the queue ends',
        usage: 'playleave <query>',
        examples: ['playleave NF The Search'],
    },
    aliases: ['pleave'],
    args: true,
    defer: true,
    dj: false,
    active: false,
    requirePlayer: false,
    options: [
        {
            name: 'query',
            description: 'Track, search term, or playlist URL',
            type: ApplicationCommandOptionType.String,
            required: true,
        },
    ],
    run: async ({ client, ctx, player: existing, args }) => {
        const guild = ctx.guild;
        const author = ctx.author;
        if (!guild || !author) return;
        const query = args.join(' ').trim();
        if (!query) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.playleave.provideQuery')),
                ],
            });
        }
        const result = await searchTracks(client, ctx, query);
        if (!result.ok) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(
                            tr(
                                ctx,
                                result.reason === 'noNode' ? 'errors:noNode' : 'errors:searchFailed'
                            )
                        ),
                ],
            });
        }
        const tracks = tracksFromResult(result.response, { searchLimit: 50 });
        if (!tracks.length) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.playleave.noTracks')),
                ],
            });
        }
        const player =
            existing ?? (await client.queue.create(guild, ctx.voiceChannel, ctx.channel));
        const limits = await getPlayLimits(client, guild.id);
        const accepted: typeof tracks = [];
        let rejection: string | null = null;
        for (const track of tracks.slice(
            0,
            limits.maxPlaylistTracks || client.config.maxPlaylistSize
        )) {
            const song = player.buildTrack(track, author);
            rejection = checkTrack(player, song, author.id, limits, [], ctx.locale);
            if (rejection) break;
            player.enqueue(song, true, false);
            accepted.push(track);
        }
        if (!accepted.length) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(
                            rejection ?? tr(ctx, 'longtail:music.playleave.noAccepted')
                        ),
                ],
            });
        }
        void player.persist();
        player.leaveOnEnd = true;
        await player.isPlaying();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        accepted.length === 1
                            ? tr(ctx, 'longtail:music.playleave.queuedOne')
                            : tr(ctx, 'longtail:music.playleave.queued', {
                                  count: accepted.length,
                              })
                    ),
            ],
        });
    },
});
