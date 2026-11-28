import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { parseTime } from '../../lib/QueueTools.js';

export default defineMusicCommand({
    name: 'forward',
    description: {
        content: 'Winds the current track forward',
        usage: 'forward <time>',
        examples: ['forward 30s', 'forward 01:30'],
    },
    aliases: ['fw', 'forwards'],
    args: true,
    dj: false,
    requireTrack: true,
    options: [
        {
            name: 'time',
            description: 'Amount to move forward (30s, 1m, 01:30)',
            type: ApplicationCommandOptionType.String,
            required: true,
        },
    ],
    run: async ({ client, ctx, player, current, args }) => {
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
        const duration = current.info.length;
        const position =
            duration > 0
                ? Math.min(duration, player.player.position + ms)
                : player.player.position + ms;
        player.seek(position);
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(ctx, 'longtail:music.movedForward', {
                            time: client.utils.formatTime(position),
                        })
                    ),
            ],
        });
    },
});
