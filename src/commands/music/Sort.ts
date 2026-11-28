import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { parseFlagArgs } from '../../lib/flagArgs.js';
import { tr } from '../../lib/i18nContext.js';
import { SortDirection, SortField, sortQueue } from '../../lib/QueueTools.js';

export default defineMusicCommand({
    name: 'sort',
    description: {
        content: 'Sorts the queued tracks',
        usage: 'sort <by> [order]',
        examples: ['sort by:title order:asc'],
    },
    aliases: ['sortqueue'],
    requireQueue: 1,
    queueEmptyKey: 'longtail:music.sortNoQueue',
    options: [
        {
            name: 'by',
            description: 'Field to sort by',
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
                { name: 'Title', value: 'title' },
                { name: 'Author', value: 'author' },
                { name: 'Duration', value: 'duration' },
                { name: 'Requester', value: 'requester' },
            ],
        },
        {
            name: 'order',
            description: 'Sort direction',
            type: ApplicationCommandOptionType.String,
            required: false,
            choices: [
                { name: 'Ascending', value: 'asc' },
                { name: 'Descending', value: 'desc' },
            ],
        },
    ],
    run: async ({ client, ctx, player, args }) => {
        const flags = parseFlagArgs(args, ['by', 'order']);
        const field = (
            ctx.isInteraction
                ? ctx.interaction?.options.getString('by')
                : flags.values.get('by') || args[0]
        ) as SortField | undefined;
        const direction = ((ctx.isInteraction
            ? ctx.interaction?.options.getString('order')
            : flags.values.get('order') || args[1]) ?? 'asc') as SortDirection;
        if (!field || !['title', 'author', 'duration', 'requester'].includes(field)) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.sortInvalidField')),
                ],
            });
        }
        if (!['asc', 'desc'].includes(direction)) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.sortInvalidOrder')),
                ],
            });
        }
        player.queue = sortQueue(player.queue, field, direction);
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(ctx, 'longtail:music.sortDone', {
                            count: player.queue.length,
                            field,
                            direction,
                        })
                    ),
            ],
        });
    },
});
