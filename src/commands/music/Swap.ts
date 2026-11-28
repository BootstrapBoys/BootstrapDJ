import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'swap',
    description: {
        content: 'Swaps two queued tracks',
        usage: 'swap <first> <second>',
        examples: ['swap 1 3'],
    },
    aliases: ['swapqueue'],
    args: true,
    requireQueue: 2,
    queueEmptyKey: 'longtail:music.swapTooFew',
    options: [
        {
            name: 'first',
            description: 'First queue position (1-based)',
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
        },
        {
            name: 'second',
            description: 'Second queue position (1-based)',
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
        },
    ],
    run: async ({ client, ctx, player, args }) => {
        const first = Number(args[0]);
        const second = Number(args[1]);
        if (
            !Number.isInteger(first) ||
            !Number.isInteger(second) ||
            first < 1 ||
            second < 1 ||
            first > player.queue.length ||
            second > player.queue.length
        ) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(
                            tr(ctx, 'longtail:music.swapRange', { max: player.queue.length })
                        ),
                ],
            });
        }
        const a = first - 1;
        const b = second - 1;
        [player.queue[a], player.queue[b]] = [player.queue[b], player.queue[a]];
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(tr(ctx, 'longtail:music.swapDone', { first, second })),
            ],
        });
    },
});
