import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'reverse',
    description: {
        content: 'Reverses the queued tracks',
        usage: 'reverse',
        examples: ['reverse'],
    },
    aliases: ['rev'],
    requireQueue: 1,
    queueEmptyKey: 'longtail:music.reverse.empty',
    run: async ({ client, ctx, player }) => {
        player.queue.reverse();
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(
                            ctx,
                            player.queue.length === 1
                                ? 'longtail:music.reverse.reversedOne'
                                : 'longtail:music.reverse.reversedMany',
                            { count: player.queue.length }
                        )
                    ),
            ],
        });
    },
});
