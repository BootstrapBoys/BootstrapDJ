import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'selectrandom',
    description: {
        content: 'Moves a random queued track to the front',
        usage: 'selectrandom',
        examples: ['selectrandom'],
    },
    aliases: ['randompick'],
    requireQueue: 1,
    run: async ({ client, ctx, player }) => {
        const index = Math.floor(Math.random() * player.queue.length);
        const [track] = player.queue.splice(index, 1);
        player.queue.unshift(track);
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(ctx, 'longtail:music.selectRandom.next', {
                            title: track.info.title,
                        })
                    ),
            ],
        });
    },
});
