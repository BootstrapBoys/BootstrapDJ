import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'replay',
    description: {
        content: 'Replays the current track from the start',
        examples: ['replay'],
        usage: 'replay',
    },
    dj: false,
    requireTrack: true,
    run: async ({ client, ctx, player, current }) => {
        const embed = client.embed();
        if (current.info.isStream || !current.info.isSeekable) {
            return await ctx.sendMessage({
                embeds: [
                    embed
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.replay.notSeekable')),
                ],
            });
        }

        player.seek(0);
        return await ctx.sendMessage({
            embeds: [
                embed.setColor(client.color.main).setDescription(
                    tr(ctx, 'longtail:music.replay.replaying', {
                        title: current.info.title,
                    })
                ),
            ],
        });
    },
});
