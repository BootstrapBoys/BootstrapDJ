import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'removekeyword',
    description: {
        content: 'Removes queued tracks matching a keyword',
        usage: 'removekeyword <keyword>',
        examples: ['removekeyword live'],
    },
    aliases: ['rk'],
    args: true,
    requireQueue: 1,
    options: [
        {
            name: 'keyword',
            description: 'Text to match against title or author',
            type: ApplicationCommandOptionType.String,
            required: true,
        },
    ],
    run: async ({ client, ctx, player, args }) => {
        const keyword = args.join(' ').trim().toLowerCase();
        if (!keyword) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.removeKeyword.missing')),
                ],
            });
        }
        const before = player.queue.length;
        player.queue = player.queue.filter(track => {
            const haystack = `${track.info?.title ?? ''} ${track.info?.author ?? ''}`.toLowerCase();
            return !haystack.includes(keyword);
        });
        const removed = before - player.queue.length;
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        removed
                            ? tr(
                                  ctx,
                                  removed === 1
                                      ? 'longtail:music.removeKeyword.removedOne'
                                      : 'longtail:music.removeKeyword.removedMany',
                                  { count: removed, keyword }
                              )
                            : tr(ctx, 'longtail:music.removeKeyword.none', { keyword })
                    ),
            ],
        });
    },
});
