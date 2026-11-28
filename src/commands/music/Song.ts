import { ApplicationCommandOptionType } from 'discord.js';
import { Track } from 'shoukaku';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { searchTracks } from '../../lib/TrackSearch.js';

export default defineMusicCommand({
    name: 'song',
    description: {
        content: 'Shows information about the current or searched song',
        usage: 'song [query]',
        examples: ['song', 'song The Search NF'],
    },
    aliases: ['songinfo'],
    defer: true,
    voice: false,
    dj: false,
    active: false,
    requirePlayer: false,
    options: [
        {
            name: 'query',
            description: 'Song to look up; defaults to the current track',
            type: ApplicationCommandOptionType.String,
            required: false,
        },
    ],
    run: async ({ client, ctx, player, args }) => {
        const query = args.join(' ').trim();
        let track: Track | null = player?.current ?? null;
        if (query) {
            const result = await searchTracks(client, ctx, query);
            if (!result.ok) {
                return await ctx.sendMessage({
                    embeds: [
                        client
                            .embed()
                            .setColor(client.color.red)
                            .setDescription(
                                result.reason === 'noNode'
                                    ? tr(ctx, 'longtail:music.songNoNode')
                                    : tr(ctx, 'longtail:music.songNoResults', { query })
                            ),
                    ],
                });
            }
            track = client.utils.firstTrack(result.response);
        }
        if (!track) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(
                            query
                                ? tr(ctx, 'longtail:music.songNoResults', { query })
                                : tr(ctx, 'longtail:music.songNothingPlaying')
                        ),
                ],
            });
        }
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setTitle(track.info.title)
                    .setURL(track.info.uri ?? null)
                    .setDescription(
                        [
                            tr(ctx, 'longtail:music.songArtist', { artist: track.info.author }),
                            tr(ctx, 'longtail:music.songDuration', {
                                duration: track.info.isStream
                                    ? 'LIVE'
                                    : client.utils.formatTime(track.info.length),
                            }),
                            tr(ctx, 'longtail:music.songSource', { source: track.info.sourceName }),
                            track.info.uri
                                ? tr(ctx, 'longtail:music.songUrl', { uri: track.info.uri })
                                : '',
                        ]
                            .filter(Boolean)
                            .join('\n')
                    ),
            ],
        });
    },
});
