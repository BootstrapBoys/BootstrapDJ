import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'fairplay',
    description: {
        content: 'Round-robins the queue by requester',
        examples: ['fairplay'],
        usage: 'fairplay',
    },
    aliases: ['fp'],
    requireQueue: 1,
    queueEmptyKey: 'longtail:music.fairPlayEmptyQueue',
    run: async ({ client, ctx, player }) => {
        const count = player.fairPlay();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(
                            ctx,
                            count === 1
                                ? 'longtail:music.fairPlayRebalancedOne'
                                : 'longtail:music.fairPlayRebalancedMany',
                            { count }
                        )
                    ),
            ],
        });
    },
});
