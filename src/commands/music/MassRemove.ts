import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { removeRange } from '../../lib/QueueTools.js';

export default defineMusicCommand({
    name: 'massremove',
    description: {
        content: 'Removes a range of queued tracks',
        usage: 'massremove <from> <to>',
        examples: ['massremove 2 5'],
    },
    aliases: ['mr'],
    args: true,
    requireQueue: 1,
    options: [
        {
            name: 'from',
            description: 'First position to remove (1-based)',
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
        },
        {
            name: 'to',
            description: 'Last position to remove (1-based)',
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
        },
    ],
    run: async ({ client, ctx, player, args }) => {
        const from = Number(args[0]);
        const to = Number(args[1]);
        if (
            !Number.isInteger(from) ||
            !Number.isInteger(to) ||
            from < 1 ||
            to < from ||
            to > player.queue.length
        ) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(
                            tr(ctx, 'longtail:music.massRemoveInvalidRange', {
                                max: player.queue.length,
                            })
                        ),
                ],
            });
        }
        const removed = removeRange(player.queue, from, to);
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(
                            ctx,
                            removed.length === 1
                                ? 'longtail:music.massRemoveRemovedOne'
                                : 'longtail:music.massRemoveRemovedMany',
                            { count: removed.length }
                        )
                    ),
            ],
        });
    },
});
