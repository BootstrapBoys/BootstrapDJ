import { ApplicationCommandOptionType } from 'discord.js';

import { readUserOption } from '../../core/Context.js';
import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineMusicCommand({
    name: 'requested',
    description: {
        content: 'Shows queued tracks requested by a user',
        usage: 'requested [user]',
        examples: ['requested', 'requested @user'],
    },
    aliases: ['req'],
    voice: false,
    dj: false,
    active: false,
    requirePlayer: false,
    requireTrack: true,
    options: [
        {
            name: 'user',
            description: 'Whose requests to show (defaults to you)',
            type: ApplicationCommandOptionType.User,
            required: false,
        },
    ],
    run: async ({ client, ctx, player }) => {
        const target =
            (await readUserOption(
                ctx,
                'user',
                () => ctx.message?.mentions.users.first() ?? null
            )) ?? ctx.author;
        if (!target) return;
        const tracks = player.queue.filter(track => {
            const requester = track.info.requester as { id?: string } | undefined;
            return requester?.id === target.id;
        });
        if (!tracks.length) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.main)
                        .setDescription(
                            tr(ctx, 'longtail:music.requested.none', { user: target.username })
                        ),
                ],
            });
        }
        const lines = tracks
            .slice(0, 15)
            .map(
                (track, index) => `**${index + 1}.** [${track.info.title}](${track.info.uri ?? ''})`
            );
        const suffix =
            tracks.length > 15
                ? `\n${tr(ctx, 'longtail:music.requested.more', { count: tracks.length - 15 })}`
                : '';
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setTitle(tr(ctx, 'longtail:music.requested.title', { user: target.username }))
                    .setDescription(`${lines.join('\n')}${suffix}`.slice(0, 4096)),
            ],
        });
    },
});
