import { ApplicationCommandOptionType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { checkTrack, getPlayLimits } from '../../lib/PlayLimits.js';
import { trackIdentity } from '../../lib/QueueTools.js';
import { readRecentPlayback } from '../../lib/RecentTracks.js';

export default defineMusicCommand({
    name: 'playrecent',
    description: {
        content: 'Queues tracks from recent playback history',
        usage: 'playrecent [count]',
        examples: ['playrecent 5'],
    },
    aliases: ['pr'],
    defer: true,
    dj: false,
    active: false,
    requirePlayer: false,
    options: [
        {
            name: 'count',
            description: 'How many recent tracks to queue (1-20)',
            type: ApplicationCommandOptionType.Integer,
            required: false,
            minValue: 1,
            maxValue: 20,
        },
    ],
    run: async ({ client, ctx, player: existing, args }) => {
        const guild = ctx.guild;
        const author = ctx.author;
        if (!guild || !author) return;
        const vc = ctx.voiceChannel;
        const player = existing ?? (await client.queue.create(guild, vc, ctx.channel));
        const count = Math.min(20, Math.max(1, Number(args[0]) || 5));
        // Fetch one extra row because the currently playing track is recorded
        // as recent when it starts, but should not be re-queued behind itself.
        const currentId = player.current ? trackIdentity(player.current) : null;
        const recent = (await readRecentPlayback(client, guild.id, player, count + 1, author))
            .reverse()
            .filter(track => !currentId || trackIdentity(track) !== currentId)
            .slice(-count);
        if (!recent.length) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.playrecent.noHistory')),
                ],
            });
        }
        const limits = await getPlayLimits(client, guild.id);
        const accepted: typeof recent = [];
        for (const track of recent) {
            if (checkTrack(player, track, author.id, limits, [], ctx.locale)) break;
            player.enqueue(track, true, false);
            accepted.push(track);
        }
        if (!accepted.length) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.playrecent.noneFit')),
                ],
            });
        }
        void player.persist();
        await player.isPlaying();
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        accepted.length === 1
                            ? tr(ctx, 'longtail:music.playrecent.queuedOne')
                            : tr(ctx, 'longtail:music.playrecent.queued', {
                                  count: accepted.length,
                              })
                    ),
            ],
        });
    },
});
