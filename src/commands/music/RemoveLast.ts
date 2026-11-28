import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'removelast',
    description: {
        content: 'Removes the last queued track',
        usage: 'removelast',
        examples: ['removelast'],
    },
    aliases: ['rl'],
    requireQueue: 1,
    run: async ({ client, ctx, player }) => {
        const track = player.queue.pop();
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(ctx, 'longtail:music.removeLast.removed', {
                            title:
                                track?.info.title ?? tr(ctx, 'longtail:music.removeLast.unknown'),
                        })
                    ),
            ],
        });
    },
});
