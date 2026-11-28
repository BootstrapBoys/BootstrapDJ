import { ApplicationCommandOptionType } from 'discord.js';

import { readAttachmentOption } from '../../core/Context.js';
import { defineMusicCommand, type MusicRunContext } from '../../lib/musicCommand.js';
import { tr } from '../../lib/i18nContext.js';
import { runPlayRequest } from '../../lib/PlayRequest.js';

/** Discord's standard non-boosted attachment ceiling. */
const MAX_LOCAL_ATTACHMENT_BYTES = 25 * 1024 * 1024;

async function reject(
    client: MusicRunContext['client'],
    ctx: MusicRunContext['ctx'],
    description: string
): Promise<void> {
    await ctx.sendMessage({
        embeds: [client.embed().setColor(client.color.red).setDescription(description)],
    });
}

export default defineMusicCommand({
    name: 'playlocal',
    description: {
        content: 'Plays an audio or video file uploaded to Discord',
        examples: ['playlocal file:<attachment>'],
        usage: 'playlocal <file>',
    },
    aliases: ['plocal'],
    args: false,
    dj: false,
    active: false,
    requirePlayer: false,
    defer: true,
    clientPermissions: ['SendMessages', 'ViewChannel', 'EmbedLinks', 'Connect', 'Speak'],
    options: [
        {
            name: 'file',
            description: 'The audio or video file to play',
            type: ApplicationCommandOptionType.Attachment,
            required: true,
        },
    ],
    run: async ({ client, ctx }) => {
        const attachment =
            readAttachmentOption(ctx, 'file', () => ctx.message?.attachments.first() ?? null) ??
            undefined;
        if (!attachment) {
            return await reject(client, ctx, tr(ctx, 'longtail:music.playlocal.attachFile'));
        }
        const contentType = attachment.contentType ?? '';
        if (!contentType.startsWith('audio/') && !contentType.startsWith('video/')) {
            return await reject(client, ctx, tr(ctx, 'longtail:music.playlocal.invalidType'));
        }
        if (attachment.size > MAX_LOCAL_ATTACHMENT_BYTES) {
            return await reject(client, ctx, tr(ctx, 'longtail:music.playlocal.tooLarge'));
        }
        return await runPlayRequest(client, ctx, [attachment.url], 'queue');
    },
});
