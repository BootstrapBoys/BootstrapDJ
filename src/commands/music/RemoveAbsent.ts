import { ChannelType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { requesterId } from '../../lib/QueueTools.js';

export default defineMusicCommand({
    name: 'removeabsent',
    description: {
        content: 'Removes tracks requested by users not in the voice channel',
        usage: 'removeabsent',
        examples: ['removeabsent'],
    },
    aliases: ['ra'],
    requireQueue: 1,
    run: async ({ client, ctx, guild, player }) => {
        const channel = player.voiceId ? guild.channels.cache.get(player.voiceId) : null;
        if (
            !channel ||
            (channel.type !== ChannelType.GuildVoice &&
                channel.type !== ChannelType.GuildStageVoice)
        ) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.removeabsent.notInVoice')),
                ],
            });
        }
        const present = new Set(channel.members.keys());
        const before = player.queue.length;
        player.queue = player.queue.filter(track => {
            const requester = requesterId(track);
            return requester === 'unknown' || present.has(requester);
        });
        const removed = before - player.queue.length;
        await player.persist();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        removed === 0
                            ? tr(ctx, 'longtail:music.removeabsent.noneRemoved')
                            : removed === 1
                              ? tr(ctx, 'longtail:music.removeabsent.removedOne')
                              : tr(ctx, 'longtail:music.removeabsent.removed', { count: removed })
                    ),
            ],
        });
    },
});
