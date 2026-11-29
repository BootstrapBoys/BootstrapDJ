import { ApplicationCommandOptionType } from 'discord.js';

import { BootstrapClient, Command, Context } from '../../core/index.js';
import { tr } from '../../lib/i18nContext.js';
import { enqueueStoredPlaylist } from '../../lib/PlaylistQueue.js';
import { rejectBlacklistedRequester } from '../../lib/SongBlacklist.js';

export default class Load extends Command {
    public constructor(client: BootstrapClient) {
        super(client, {
            name: 'load',
            description: {
                content: 'Loads a playlist',
                examples: ['load <playlist>'],
                usage: 'load <playlist>',
            },
            category: 'playlist',
            aliases: [],
            cooldown: 3,
            args: true,
            player: { voice: true, dj: false, active: false, djPerm: null },
            permissions: {
                dev: false,
                client: ['SendMessages', 'ViewChannel', 'EmbedLinks'],
                user: [],
            },
            slashCommand: false,
            defer: true,
            options: [
                {
                    name: 'playlist',
                    description: 'The playlist you want to load',
                    type: ApplicationCommandOptionType.String,
                    required: true,
                    autocomplete: true,
                },
            ],
        });
    }

    private copy(
        ctx: Context,
        key: string,
        variables: Record<string, string | number> = {}
    ): string {
        return tr(ctx, `longtail:manage.load.${key}`, variables);
    }

    private fail(client: BootstrapClient, ctx: Context, text: string): Promise<unknown> {
        return ctx.sendMessage({ embeds: [{ description: text, color: client.color.red }] });
    }

    public async run(client: BootstrapClient, ctx: Context, args: string[]): Promise<unknown> {
        const guild = ctx.guild;
        const author = ctx.author;
        if (!guild || !author) return;
        if (await rejectBlacklistedRequester(client, ctx)) return;
        const name = args.join(' ').trim();

        const playlist = await client.db.playlists.get(author.id, name);
        if (!playlist) return await this.fail(client, ctx, this.copy(ctx, 'notExist'));

        const rows = await client.db.playlists.songs(author.id, name);
        if (rows.length === 0) return await this.fail(client, ctx, this.copy(ctx, 'empty'));

        const { queued, skipped } = await enqueueStoredPlaylist(
            client,
            guild,
            ctx.voiceChannel,
            ctx.channel,
            author,
            rows
        );
        return await ctx.sendMessage({
            embeds: [
                {
                    description: this.copy(ctx, skipped > 0 ? 'loadedSkipped' : 'loaded', {
                        name: playlist.name,
                        count: queued,
                        skipped,
                    }),
                    color: client.color.main,
                },
            ],
        });
    }
}
