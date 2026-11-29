import { ApplicationCommandOptionType } from 'discord.js';

import { BootstrapClient, Command, Context } from '../../core/index.js';
import { trackKey } from '../../data/TrackIdentity.js';
import { type ArgumentContract, readArguments } from '../../lib/commandArguments.js';
import { tr } from '../../lib/i18nContext.js';
import { resolveSearchEngine } from '../../lib/SearchEngine.js';

type Field = 'playlist' | 'song';

/** The playlist is one word; everything after it is the song to search for. */
const REMOVE_SONG_ARGUMENTS: ArgumentContract<Field> = {
    layouts: {
        default: [
            { name: 'playlist', at: 0 },
            { name: 'song', at: 'rest' },
        ],
    },
};

export default class RemoveSong extends Command {
    public constructor(client: BootstrapClient) {
        super(client, {
            name: 'removesong',
            description: {
                content: 'Removes a song from a playlist',
                examples: ['removesong <playlist> <song>'],
                usage: 'removesong <playlist> <song>',
            },
            category: 'playlist',
            aliases: ['rs'],
            cooldown: 3,
            args: true,
            player: { voice: false, dj: false, active: false, djPerm: null },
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
                    description: 'The playlist to edit',
                    type: ApplicationCommandOptionType.String,
                    required: true,
                    autocomplete: true,
                },
                {
                    name: 'song',
                    description: 'The song to remove',
                    type: ApplicationCommandOptionType.String,
                    required: true,
                },
            ],
        });
    }

    private copy(
        ctx: Context,
        key: string,
        variables: Record<string, string | number> = {}
    ): string {
        return tr(ctx, `longtail:manage.removeSong.${key}`, variables);
    }

    private fail(client: BootstrapClient, ctx: Context, text: string): Promise<unknown> {
        return ctx.sendMessage({
            embeds: [client.embed().setColor(client.color.red).setDescription(text)],
        });
    }

    public async run(client: BootstrapClient, ctx: Context, args: string[]): Promise<unknown> {
        const author = ctx.author;
        if (!author) return;

        const input = readArguments(ctx, args, REMOVE_SONG_ARGUMENTS);
        const playlist = input.get('playlist');
        const query = input.get('song');

        if (!playlist || !query) return await this.fail(client, ctx, this.copy(ctx, 'missing'));

        const data = await client.db.playlists.get(author.id, playlist);
        if (!data) return await this.fail(client, ctx, this.copy(ctx, 'notExist'));
        if (!client.queue.hasNode) {
            return await this.fail(client, ctx, this.copy(ctx, 'noNode'));
        }

        const track = client.utils.firstTrack(
            await client.queue.search(query, await resolveSearchEngine(client, ctx))
        );
        if (!track) return await this.fail(client, ctx, this.copy(ctx, 'noResults', { query }));

        const label = `[${track.info.title}](${track.info.uri})`;
        const removed = await client.db.playlists.removeSong(author.id, data.name, trackKey(track));
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(removed ? client.color.green : client.color.red)
                    .setDescription(
                        this.copy(ctx, removed ? 'removed' : 'notInPlaylist', {
                            label,
                            name: data.name,
                        })
                    ),
            ],
        });
    }
}
