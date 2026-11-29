import { TextChannel } from 'discord.js';

import { BootstrapClient } from '../core/index.js';

/** Severity → embed stripe colour for the configured log channel. */
const STRIPE: Record<string, number> = {
    error: 0xff0000,
    warn: 0xffff00,
    info: 0x00ff00,
    success: 0x00ff00,
};

/**
 * Resolve the channel configured for audit output.
 *
 * One policy for every poster: the configured id must resolve to a text
 * channel the bot may post in. The channel cache answers first so the
 * per-event audit path stays off the REST queue, and a fetch covers a channel
 * this process has not seen yet — without that fallback an uncached channel
 * silently swallows every audit line while the guild notice still posts.
 */
export async function resolveLogChannel(client: BootstrapClient): Promise<TextChannel | null> {
    const channelId = client?.config?.logChannelId;
    const channels = client?.channels;
    if (!channelId || !channels) return null;

    const channel =
        channels.cache.get(channelId) ?? (await channels.fetch(channelId).catch(() => null));
    if (!(channel instanceof TextChannel) || !channel.isSendable()) return null;
    return channel;
}

/**
 * Post a status line to the audit channel.
 *
 * The channel is optional at runtime: installations without LOG_CHANNEL_ID,
 * without a resolvable channel, or without Send Message permission simply skip
 * the notice. Logging must never take a command down.
 */
export default class BotLog {
    public static send(client: BootstrapClient, message: string, type: string): void {
        void resolveLogChannel(client)
            .then(channel => {
                if (!channel) return;
                const embed = client
                    .embed()
                    .setColor(STRIPE[type] ?? 0x000000)
                    .setDescription(message)
                    .setTimestamp();
                void channel.send({ embeds: [embed] }).catch(() => {});
            })
            .catch(() => {});
    }
}
