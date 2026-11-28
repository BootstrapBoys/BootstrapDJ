import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'massmove',
    description: {
        content: 'Moves a block of queued tracks',
        usage: 'massmove <from> <to> <destination>',
        examples: ['massmove 2 4 1'],
    },
    aliases: ['mm'],
    args: true,
    requireQueue: 2,
    queueEmptyKey: 'longtail:music.massMoveNeedsTwo',
    options: [
        {
            name: 'from',
            description: 'First position in the block (1-based)',
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
        },
        {
            name: 'to',
            description: 'Last position in the block (1-based)',
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
        },
        {
            name: 'destination',
            description: 'Insertion position in the resulting queue (1-based)',
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
        },
    ],
    run: async ({ client, ctx, player, args }) => {
        const from = Number(args[0]);
        const to = Number(args[1]);
        const destination = Number(args[2]);
        if (
            !Number.isInteger(from) ||
            !Number.isInteger(to) ||
            !Number.isInteger(destination) ||
            from < 1 ||
            to < from ||
            to > player.queue.length ||
            destination < 1 ||
            destination > player.queue.length
        ) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(
                            tr(ctx, 'longtail:music.massMoveInvalidPositions', {
                                max: player.queue.length,
                            })
                        ),
                ],
            });
        }
        const block = player.queue.splice(from - 1, to - from + 1);
        const insertAt = Math.min(destination - 1, player.queue.length);
        player.queue.splice(insertAt, 0, ...block);
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(
                            ctx,
                            block.length === 1
                                ? 'longtail:music.massMoveMovedOne'
                                : 'longtail:music.massMoveMovedMany',
                            { count: block.length, position: destination }
                        )
                    ),
            ],
        });
    },
});
