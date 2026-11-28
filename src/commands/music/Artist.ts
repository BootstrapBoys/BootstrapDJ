import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { resolveSearchEngine } from '../../lib/SearchEngine.js';

export default defineMusicCommand({
    name: 'artist',
    description: {
        content: 'Looks up an artist or queues their top result',
        usage: 'artist <name>',
        examples: ['artist NF'],
    },
    aliases: ['artistsearch', 'artistinfo'],
    args: true,
    defer: true,
    voice: false,
    dj: false,
    active: false,
    requirePlayer: false,
    options: [
        {
            name: 'name',
            description: 'Artist name',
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
                        .setDescription(tr(ctx, 'longtail:music.artistNoName')),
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
        const track = client.utils.firstTrack(res);
        if (!track) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.artistNoResults', { query })),
                ],
            });
        }
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setTitle(track.info.author)
                    .setDescription(
                        tr(ctx, 'longtail:music.artistTopResult', {
                            title: track.info.title,
                            uri: track.info.uri ?? '',
                            duration: track.info.isStream
                                ? tr(ctx, 'longtail:music.live')
                                : client.utils.formatTime(track.info.length),
                            source: track.info.sourceName,
                        })
                    ),
            ],
        });
    },
});
