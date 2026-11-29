import { ApplicationCommandOptionType, GuildMember, PermissionFlagsBits } from 'discord.js';

import { BootstrapClient, Command, Context } from '../../core/index.js';
import { type ArgumentContract, readArguments } from '../../lib/commandArguments.js';
import { tr } from '../../lib/i18nContext.js';

type Scope = 'server' | 'user';
type Field = 'trigger' | 'expansion' | 'scope';

/**
 * `add` takes every word after the trigger as the expansion, except a trailing
 * `server`/`user`, which selects the scope as it does after `remove` and
 * `clear`. The slash form passes the scope as its own option, so an expansion
 * ending in either word remains expressible there only.
 */
const MAPPINGS_ARGUMENTS: ArgumentContract<Field> = {
    action: { option: 'action', fallback: 'list' },
    layouts: {
        default: [],
        list: [],
        clear: [{ name: 'scope', at: 0, lower: true }],
        remove: [
            { name: 'trigger', at: 0, lower: true },
            { name: 'scope', at: 1, lower: true },
        ],
        add: [
            { name: 'trigger', at: 0, lower: true },
            { name: 'scope', at: { trailing: ['server', 'user'] }, lower: true },
            { name: 'expansion', at: 'rest' },
        ],
    },
};

export default class Mappings extends Command {
    public constructor(client: BootstrapClient) {
        super(client, {
            name: 'mappings',
            description: {
                content: 'Create custom prefix shortcut expansions',
                usage: 'mappings <action> [trigger] [expansion]',
                examples: ['mappings add rickroll play https://…'],
            },
            category: 'config',
            aliases: ['mapping'],
            cooldown: 3,
            args: false,
            player: { voice: false, dj: false, active: false, djPerm: null },
            permissions: {
                dev: false,
                client: ['SendMessages', 'ViewChannel', 'EmbedLinks'],
                user: [],
            },
            slashCommand: true,
            options: [
                {
                    name: 'action',
                    description: 'Add, remove, list, or clear mappings',
                    type: ApplicationCommandOptionType.String,
                    required: true,
                    choices: [
                        { name: 'add', value: 'add' },
                        { name: 'remove', value: 'remove' },
                        { name: 'list', value: 'list' },
                        { name: 'clear', value: 'clear' },
                    ],
                },
                {
                    name: 'trigger',
                    description: 'Word typed after the prefix',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                },
                {
                    name: 'expansion',
                    description: 'Command and arguments to run',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                },
                {
                    name: 'scope',
                    description: 'Server-wide or only for you',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                    choices: [
                        { name: 'server', value: 'server' },
                        { name: 'user', value: 'user' },
                    ],
                },
            ],
        });
    }

    private read(ctx: Context): {
        action: string;
        scope: Scope;
        trigger: string;
        expansion: string;
    } {
        const input = readArguments(ctx, ctx.args, MAPPINGS_ARGUMENTS);
        return {
            action: input.action,
            scope: input.get('scope') === 'user' ? 'user' : 'server',
            trigger: input.get('trigger'),
            expansion: input.get('expansion'),
        };
    }

    private copy(
        ctx: Context,
        key: string,
        variables: Record<string, string | number> = {}
    ): string {
        return tr(ctx, `longtail:manage.mappings.${key}`, variables);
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

    public async run(client: BootstrapClient, ctx: Context): Promise<unknown> {
        const guild = ctx.guild;
        const author = ctx.author;
        const member = ctx.member;
        if (!guild || !author || !(member instanceof GuildMember)) return;

        const request = this.read(ctx);
        const { action, scope, trigger, expansion } = request;
        if (scope === 'server' && !member.permissions.has(PermissionFlagsBits.ManageGuild)) {
            return await this.reply(client, ctx, this.copy(ctx, 'manageServer'), true);
        }
        const userId = scope === 'user' ? author.id : '';

        switch (action) {
            case 'list': {
                const mappings = await client.db.permissions.listCommandMappings(
                    guild.id,
                    author.id
                );
                if (mappings.length === 0) {
                    return await this.reply(client, ctx, this.copy(ctx, 'noMappings'));
                }
                const lines = mappings.map(
                    entry => `\`${entry.trigger}\` → \`${entry.expansion}\` (${entry.scope})`
                );
                return await ctx.sendMessage({
                    embeds: [
                        client
                            .embed()
                            .setColor(client.color.main)
                            .setTitle(this.copy(ctx, 'listTitle'))
                            .setDescription(lines.join('\n').slice(0, 4096)),
                    ],
                });
            }
            case 'clear': {
                const removed = await client.db.permissions.clearCommandMappings(
                    guild.id,
                    scope,
                    userId
                );
                return await this.reply(
                    client,
                    ctx,
                    this.copy(ctx, removed === 1 ? 'cleared' : 'clearedPlural', {
                        count: removed,
                        scope,
                    })
                );
            }
            default:
                break;
        }

        if (!/^[a-z0-9_-]{1,32}$/.test(trigger)) {
            return await this.reply(client, ctx, this.copy(ctx, 'invalidTrigger'), true);
        }

        if (action === 'remove') {
            const removed = await client.db.permissions.deleteCommandMapping(
                guild.id,
                scope,
                userId,
                trigger
            );
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(removed ? client.color.green : client.color.red)
                        .setDescription(
                            this.copy(ctx, removed ? 'removed' : 'notFound', { trigger })
                        ),
                ],
            });
        }

        if (!expansion)
            return await this.reply(client, ctx, this.copy(ctx, 'expansionRequired'), true);
        const target = expansion
            .split(/\s+/)[0]
            ?.replace(/^[^\w]+/, '')
            .toLowerCase();
        if (!target || !client.commands.has(target)) {
            return await this.reply(
                client,
                ctx,
                this.copy(ctx, 'unknownCommand', { target: target || 'none' }),
                true
            );
        }
        // Prefix resolution expands mappings before it looks a command up, so a
        // trigger that names a command or alias would shadow it for the guild.
        if (client.commands.has(trigger) || client.aliases.has(trigger)) {
            return await this.reply(
                client,
                ctx,
                this.copy(ctx, 'triggerIsCommand', { trigger }),
                true
            );
        }

        await client.db.permissions.setCommandMapping(guild.id, scope, userId, trigger, expansion);
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.green)
                    .setDescription(this.copy(ctx, 'created', { trigger, expansion, scope })),
            ],
        });
    }
}
