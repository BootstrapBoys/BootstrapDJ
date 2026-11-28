import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'recentlyplayed',
    description: {
        content: 'Shows recently played tracks',
        usage: 'recentlyplayed',
        examples: ['recentlyplayed'],
    },
    aliases: ['history', 'rp'],
    voice: false,
    dj: false,
    active: false,
    requirePlayer: false,
    run: async ({ client, ctx, player }) => {
        const history = (player?.history ?? []).slice(-10).reverse();
        if (!history.length) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.main)
                        .setDescription(tr(ctx, 'longtail:music.recentlyplayed.empty')),
                ],
            });
        }
        const lines = history.map((track, index) =>
            tr(ctx, 'longtail:music.recentlyplayed.line', {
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
                    .setTitle(tr(ctx, 'longtail:music.recentlyplayed.title'))
                    .setDescription(lines.join('\n').slice(0, 4096)),
            ],
        });
    },
});
