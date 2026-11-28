import { ApplicationCommandOptionType } from 'discord.js';
import { LoadType } from 'shoukaku';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { searchTracks } from '../../lib/TrackSearch.js';

export default defineMusicCommand({
    name: 'top',
    description: {
        content: 'Shows top search results for a query',
        usage: 'top [query]',
        examples: ['top', 'top NF'],
    },
    aliases: ['topsongs', 'topresults'],
    defer: true,
    voice: false,
    dj: false,
    active: false,
    requirePlayer: false,
    options: [
        {
            name: 'query',
            description: 'Search query; defaults to top hits',
            type: ApplicationCommandOptionType.String,
            required: false,
        },
    ],
    run: async ({ client, ctx, args }) => {
        const query = args.join(' ').trim() || 'top hits';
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
        const res = result.response;
        if (res.loadType !== LoadType.SEARCH) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.topNoResults', { query })),
                ],
            });
        }
        const lines = res.data
            .slice(0, 10)
            .map(
                (track, index) =>
                    `**${index + 1}.** [${track.info.title}](${track.info.uri}) — ${track.info.author}`
            );
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setTitle(tr(ctx, 'longtail:music.topTitle', { query }))
                    .setDescription(lines.join('\n') || tr(ctx, 'longtail:music.topEmpty')),
            ],
        });
    },
});
