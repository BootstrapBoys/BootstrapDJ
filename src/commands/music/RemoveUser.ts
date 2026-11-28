import { ApplicationCommandOptionType } from 'discord.js';

import { readUserOption } from '../../core/Context.js';
import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { requesterFilter } from '../../lib/QueueTools.js';

export default defineMusicCommand({
    name: 'removeuser',
    description: {
        content: 'Removes a user’s queued tracks',
        usage: 'removeuser <user>',
        examples: ['removeuser @user'],
    },
    aliases: ['ru'],
    args: true,
    requireQueue: 1,
    options: [
        {
            name: 'user',
            description: 'User whose tracks should be removed',
            type: ApplicationCommandOptionType.User,
            required: true,
        },
    ],
    run: async ({ client, ctx, player, args }) => {
        const target = await readUserOption(ctx, 'user', () =>
            client.users.fetch(String(args[0]).replace(/[<@!>]/g, '')).catch(() => null)
        );
        if (!target) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.removeUser.unresolved')),
                ],
            });
        }
        const before = player.queue.length;
        player.queue = player.queue.filter(track => !requesterFilter([track], target.id).length);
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
                                      ? 'longtail:music.removeUser.removedOne'
                                      : 'longtail:music.removeUser.removedMany',
                                  { count: removed, user: target.username }
                              )
                            : tr(ctx, 'longtail:music.removeUser.none', { user: target.username })
                    ),
            ],
        });
    },
});
