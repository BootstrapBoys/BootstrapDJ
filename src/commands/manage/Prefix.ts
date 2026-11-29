import { ApplicationCommandOptionType } from 'discord.js';

import { BootstrapClient, Command, Context } from '../../core/index.js';
import { tr } from '../../lib/i18nContext.js';

const MAX_PIECE = 3;

export default class Prefix extends Command {
    public constructor(client: BootstrapClient) {
        super(client, {
            name: 'prefix',
            description: {
                content: "Shows the bot's prefix",
                examples: ['prefix set', 'prefix reset', 'prefix set !'],
                usage: 'prefix set, prefix reset, prefix set !',
            },
            category: 'general',
            aliases: ['prefix'],
            cooldown: 3,
            args: true,
            player: { voice: false, dj: false, active: false, djPerm: null },
            permissions: {
                dev: false,
                client: ['SendMessages', 'ViewChannel', 'EmbedLinks'],
                user: ['ManageGuild'],
            },
            slashCommand: true,
            options: [
                {
                    name: 'set',
                    description: 'Sets the prefix',
                    type: ApplicationCommandOptionType.Subcommand,
                    options: [
                        {
                            name: 'prefix',
                            description: 'The prefix you want to set',
                            type: ApplicationCommandOptionType.String,
                            required: true,
                        },
                    ],
                },
                {
                    name: 'reset',
                    description: 'Resets the prefix to the default one',
                    type: ApplicationCommandOptionType.Subcommand,
                },
            ],
        });
    }

    private copy(
        ctx: Context,
        key: string,
        variables: Record<string, string | number> = {}
    ): string {
        return tr(ctx, `longtail:manage.prefix.${key}`, variables);
    }

    private reply(
        client: BootstrapClient,
        ctx: Context,
        text: string,
        error: boolean = false
    ): Promise<unknown> {
        return ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(error ? client.color.red : client.color.main)
                    .setDescription(text),
            ],
        });
    }

    public async run(client: BootstrapClient, ctx: Context, args: string[]): Promise<unknown> {
        const guildId = ctx.guild?.id;
        if (!guildId) return;

        const interaction = ctx.interaction;
        const sub = interaction
            ? (interaction.options.getSubcommand(false) ?? '')
            : (args[0] ?? '');
        const value = interaction
            ? (interaction.options.getString('prefix') ?? '')
            : (args[1] ?? '');

        const record = await client.db.guilds.get(guildId);
        const current = record?.prefix ?? client.config.prefix;

        if (sub === 'set') {
            if (!value)
                return await this.reply(
                    client,
                    ctx,
                    this.copy(ctx, 'current', { prefix: current })
                );
            const pieces = value
                .split(',')
                .map(piece => piece.trim())
                .filter(Boolean);
            if (pieces.length === 0 || pieces.some(piece => piece.length > MAX_PIECE)) {
                return await this.reply(client, ctx, this.copy(ctx, 'invalid'), true);
            }
            await client.db.guilds.setPrefix(guildId, value);
            return await this.reply(client, ctx, this.copy(ctx, 'now', { prefix: value }));
        }

        if (sub === 'reset') {
            if (!record)
                return await this.reply(
                    client,
                    ctx,
                    this.copy(ctx, 'current', { prefix: client.config.prefix })
                );
            await client.db.guilds.setPrefix(guildId, client.config.prefix);
            return await this.reply(
                client,
                ctx,
                this.copy(ctx, 'now', { prefix: client.config.prefix })
            );
        }

        return await this.reply(client, ctx, this.copy(ctx, 'usage'), true);
    }
}
