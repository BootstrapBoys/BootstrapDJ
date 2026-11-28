import { ChannelType } from 'discord.js';

import { defineMusicCommand } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';

type Vote = { key: string; voters: Set<string> };

const votes = new Map<string, Vote>();

/** A new track or a replaced player invalidates every vote cast on the old one. */
export function clearVoteSkip(guildId: string): void {
    votes.delete(guildId);
}

export default defineMusicCommand({
    name: 'voteskip',
    description: {
        content: 'Starts or joins a vote to skip the current track',
        usage: 'voteskip',
        examples: ['voteskip'],
    },
    aliases: ['vskip'],
    dj: false,
    requireTrack: true,
    run: async ({ client, ctx, guild, player, current }) => {
        const author = ctx.author;
        if (!author) return;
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
                        .setDescription(tr(ctx, 'longtail:music.voteSkipNoVoice')),
                ],
            });
        }
        const listeners = channel.members.filter(member => !member.user.bot).size;
        const settings = await client.db.getGuildSettings(guild.id);
        if (settings.voteskip === 'false') {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'longtail:music.voteSkipDisabled')),
                ],
            });
        }
        const percent = Math.min(100, Math.max(1, Number(settings.voteskippercent) || 50));
        const needed = Math.max(1, Math.ceil((listeners * percent) / 100));
        const key = current.info.uri ?? current.encoded;
        let vote = votes.get(guild.id);
        if (!vote || vote.key !== key) {
            vote = { key, voters: new Set() };
            votes.set(guild.id, vote);
        }
        vote.voters.add(author.id);
        if (vote.voters.size >= needed) {
            votes.delete(guild.id);
            await player.skip();
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.main)
                        .setDescription(tr(ctx, 'longtail:music.voteSkipPassed')),
                ],
            });
        }
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setDescription(
                        tr(ctx, 'longtail:music.voteSkipProgress', {
                            current: vote.voters.size,
                            needed,
                        })
                    ),
            ],
        });
    },
});
