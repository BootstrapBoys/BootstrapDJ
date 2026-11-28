import { ApplicationCommandOptionType } from 'discord.js';

import { readStringOption } from '../../core/Context.js';
import { defineMusicCommand } from '../../lib/musicCommand.js';
import { parseFlagArgs } from '../../lib/flagArgs.js';
import { tr } from '../../lib/i18nContext.js';
import { isSortField, SORT_FIELDS, SortDirection, sortQueue } from '../../lib/QueueTools.js';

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
            choices: Object.entries(SORT_FIELDS).map(([value, field]) => ({
                name: field.label,
                value,
            })),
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
        const requestedField = readStringOption(
            ctx,
            'by',
            () => flags.values.get('by') || args[0] || null
        );
        const field = isSortField(requestedField) ? requestedField : undefined;
        const direction = (readStringOption(
            ctx,
            'order',
            () => flags.values.get('order') || args[1] || null
        ) ?? 'asc') as SortDirection;
        if (!field) {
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
