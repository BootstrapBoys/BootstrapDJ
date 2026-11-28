import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'previous',
    description: {
        content: 'Plays the previous track again',
        usage: 'previous',
        examples: ['previous'],
    },
    aliases: ['prev'],
    dj: false,
    run: async ({ client, ctx, player }) => {
        if (!player.previous) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.previous.none')),
                ],
            });
        }
        const title = player.previous.info.title;
        player.previousTrack();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(tr(ctx, 'longtail:music.previous.goingBack', { title })),
            ],
        });
    },
});
