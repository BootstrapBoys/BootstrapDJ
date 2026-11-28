import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { searchTracks } from '../../lib/TrackSearch.js';

export default defineMusicCommand({
    name: 'album',
    description: {
        content: 'Looks up an album or queues its first result',
        usage: 'album <name>',
        examples: ['album The Search'],
    },
    aliases: ['albumsearch', 'albuminfo'],
    args: true,
    defer: true,
    voice: false,
    dj: false,
    active: false,
    requirePlayer: false,
    options: [
        {
            name: 'name',
            description: 'Album name',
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
                        .setDescription(tr(ctx, 'longtail:music.albumNoName')),
                ],
            });
        }
        const result = await searchTracks(client, ctx, `album ${query}`);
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
        const track = client.utils.firstTrack(result.response);
        if (!track) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.albumNoResults', { query })),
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
                        tr(ctx, 'longtail:music.albumTrackInfo', {
                            artist: track.info.author,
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
