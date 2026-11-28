import { ApplicationCommandOptionType } from 'discord.js';

import { cancelEndTime, scheduleEndTime } from '../../lib/GuildPlaybackState.js';
import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { parseTime } from '../../lib/QueueTools.js';

// The timer state lives in GuildPlaybackState so the player lifecycle does not
// import this command; the exports stay for the module's existing API.
export { cancelEndTime, scheduleEndTime };

export default defineMusicCommand({
    name: 'endtime',
    description: {
        content: 'Stops the current track at a given time',
        usage: 'endtime <time>',
        examples: ['endtime 2:30'],
    },
    aliases: ['sendtime', 'stopat'],
    args: true,
    requireTrack: true,
    options: [
        {
            name: 'time',
            description: 'Where to stop (30s, 1m, 02:30)',
            type: ApplicationCommandOptionType.String,
            required: true,
        },
    ],
    run: async ({ client, ctx, guild, player, current, args }) => {
        const end = parseTime(args.join(' '));
        if (!end && end !== 0) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.invalidEndTime')),
                ],
            });
        }
        const duration = current.info.length;
        const target = duration > 0 ? Math.min(duration, end) : end;
        const position = player.player.position;
        if (target <= position) {
            // Any accepted /endtime replaces the previous stop-at, including
            // the immediate-skip branch.
            cancelEndTime(guild.id);
            await player.skip();
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.main)
                        .setDescription(tr(ctx, 'longtail:music.endTimeSkipped')),
                ],
            });
        }
        scheduleEndTime(guild.id, player.player, target - position, () => {
            void player.skip();
        });
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(ctx, 'longtail:music.endTimeWillStop', {
                            time: client.utils.formatTime(target),
                        })
                    ),
            ],
        });
    },
});
