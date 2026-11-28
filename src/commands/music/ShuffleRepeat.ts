import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'shufflerepeat',
    description: {
        content: 'Shuffles the queue and enables queue repeat',
        usage: 'shufflerepeat',
        examples: ['shufflerepeat'],
    },
    aliases: ['shuffleloop'],
    run: async ({ client, ctx, player }) => {
        player.setShuffle();
        player.setLoop('queue');
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(tr(ctx, 'longtail:music.shuffleRepeatDone')),
            ],
        });
    },
});
