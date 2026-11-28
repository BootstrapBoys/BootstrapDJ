import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { parseTime } from '../../lib/QueueTools.js';

export default defineMusicCommand({
    name: 'backward',
    description: {
        content: 'Winds the current track backward',
        usage: 'backward <time>',
        examples: ['backward 30s', 'backward 01:30'],
    },
    aliases: ['bw', 'backwards', 'rewind'],
    args: true,
    dj: false,
    options: [
        {
            name: 'time',
            description: 'Amount to move back (30s, 1m, 01:30)',
            type: ApplicationCommandOptionType.String,
            required: true,
        },
    ],
    run: async ({ client, ctx, player, args }) => {
        const ms = parseTime(args.join(' '));
        if (!ms) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.invalidTime')),
                ],
            });
        }
        const position = Math.max(0, player.player.position - ms);
        player.seek(position);
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(ctx, 'longtail:music.movedBack', {
                            time: client.utils.formatTime(position),
                        })
                    ),
            ],
        });
    },
});
