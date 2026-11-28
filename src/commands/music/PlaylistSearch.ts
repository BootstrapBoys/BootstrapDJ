import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { searchTracks, tracksFromResult } from '../../lib/TrackSearch.js';

export default defineMusicCommand({
    name: 'playlistsearch',
    description: {
        content: 'Shows tracks from a matching playlist',
        usage: 'playlistsearch <query>',
        examples: ['playlistsearch lofi beats'],
    },
    aliases: ['plsearch', 'searchplaylist'],
    args: true,
    defer: true,
    voice: false,
    dj: false,
    active: false,
    requirePlayer: false,
    options: [
        {
            name: 'query',
            description: 'Playlist name or URL',
            type: ApplicationCommandOptionType.String,
            required: true,
        },
    ],
    run: async ({ client, ctx, args }) => {
        const query = args.join(' ').trim();
        if (!query) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.playlistsearch.provideQuery')),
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
        const tracks = tracksFromResult(result.response);
        if (!tracks.length) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.playlistsearch.noTracks')),
                ],
            });
        }
        const lines = tracks.slice(0, 15).map((track, index) =>
            tr(ctx, 'longtail:music.playlistsearch.line', {
                index: index + 1,
                title: track.info.title,
                uri: track.info.uri ?? '',
                author: track.info.author,
            })
        );
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setTitle(tr(ctx, 'longtail:music.playlistsearch.title', { query }))
                    .setDescription(
                        `${lines.join('\n')}${
                            tracks.length > 15
                                ? `\n${tr(ctx, 'longtail:music.playlistsearch.more', {
                                      count: tracks.length - 15,
                                  })}`
                                : ''
                        }`
                    ),
            ],
        });
    },
});
