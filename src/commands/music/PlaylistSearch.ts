import { ApplicationCommandOptionType } from 'discord.js';
import { LoadType } from 'shoukaku';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { resolveSearchEngine } from '../../lib/SearchEngine.js';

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
        const res = await client.queue.search(query, await resolveSearchEngine(client, ctx));
        if (!res) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(
                            tr(ctx, client.queue.hasNode ? 'errors:searchFailed' : 'errors:noNode')
                        ),
                ],
            });
        }
        const tracks =
            res.loadType === LoadType.PLAYLIST
                ? res.data.tracks
                : res.loadType === LoadType.SEARCH
                  ? res.data
                  : res.loadType === LoadType.TRACK
                    ? [res.data]
                    : [];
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
