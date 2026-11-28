import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { dedupeQueue } from '../../lib/QueueTools.js';

export default defineMusicCommand({
    name: 'removeduplicates',
    description: {
        content: 'Removes duplicate queued tracks',
        usage: 'removeduplicates',
        examples: ['removeduplicates'],
    },
    aliases: ['rd', 'dedupe'],
    requireQueue: 1,
    run: async ({ client, ctx, player }) => {
        const before = player.queue.length;
        player.queue = dedupeQueue(player.queue);
        const removed = before - player.queue.length;
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        removed
                            ? tr(
                                  ctx,
                                  removed === 1
                                      ? 'longtail:music.removeDuplicates.removedOne'
                                      : 'longtail:music.removeDuplicates.removedMany',
                                  { count: removed }
                              )
                            : tr(ctx, 'longtail:music.removeDuplicates.none')
                    ),
            ],
        });
    },
});
