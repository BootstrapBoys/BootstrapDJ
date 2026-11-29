import { ApplicationCommandOptionType, Role, User } from 'discord.js';

import { BootstrapClient, Command, Context } from '../../core/index.js';
import { tr } from '../../lib/i18nContext.js';

type Mentionable = User | Role | null;

export default class Permissions extends Command {
    public constructor(client: BootstrapClient) {
        super(client, {
            name: 'permissions',
            description: {
                content: 'Manage per-command allow/deny rules',
                usage: 'permissions <action> [command] [target]',
                examples: ['permissions list', 'permissions deny play @role'],
            },
            category: 'config',
            aliases: ['permission'],
            cooldown: 3,
            args: false,
            player: { voice: false, dj: false, active: false, djPerm: null },
            permissions: {
                dev: false,
                client: ['SendMessages', 'ViewChannel', 'EmbedLinks'],
                user: ['ManageGuild'],
            },
            slashCommand: true,
            options: [
                {
                    name: 'action',
                    description: 'List, allow, deny, or reset rules',
                    type: ApplicationCommandOptionType.String,
                    required: true,
                    choices: [
                        { name: 'list', value: 'list' },
                        { name: 'allow', value: 'allow' },
                        { name: 'deny', value: 'deny' },
                        { name: 'reset', value: 'reset' },
                        { name: 'claim', value: 'claim' },
                        { name: 'transfer', value: 'transfer' },
                    ],
                },
                {
                    name: 'command',
                    description: 'Command name; omit on reset to clear every rule',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                },
                {
                    name: 'target',
                    description: 'User or role affected by the rule',
                    type: ApplicationCommandOptionType.Mentionable,
                    required: false,
                },
            ],
        });
    }

    private copy(
        ctx: Context,
        key: string,
        variables: Record<string, string | number> = {}
    ): string {
        return tr(ctx, `longtail:manage.permissions.${key}`, variables);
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

    private async transferOwnership(
        client: BootstrapClient,
        ctx: Context,
        action: string,
        selected: Mentionable
    ): Promise<unknown> {
        const guild = ctx.guild;
        const author = ctx.author;
        if (!guild || !author) return;
        const owner = await client.db.guilds.setting(guild.id, 'ownerid');

        if (action === 'claim' && owner) {
            return await this.reply(client, ctx, this.copy(ctx, 'alreadyOwned'), true);
        }
        if (action === 'transfer' && owner && owner !== author.id && guild.ownerId !== author.id) {
            return await this.reply(client, ctx, this.copy(ctx, 'transferForbidden'), true);
        }

        const target = action === 'claim' && !selected ? author : selected;
        if (!target || target instanceof Role) {
            return await this.reply(client, ctx, this.copy(ctx, 'mentionOwner'), true);
        }
        await client.db.guilds.setSetting(guild.id, 'ownerid', target.id);
        return await this.reply(client, ctx, this.copy(ctx, 'ownerSet', { id: target.id }));
    }

    public async run(client: BootstrapClient, ctx: Context, args: string[] = []): Promise<unknown> {
        const guild = ctx.guild;
        const author = ctx.author;
        if (!guild || !author) return;

        const interaction = ctx.interaction;
        let action: string;
        let commandName: string | null;
        let selected: Mentionable;
        if (interaction) {
            action = interaction.options.getString('action') ?? 'list';
            commandName = interaction.options.getString('command')?.toLowerCase() ?? null;
            selected = interaction.options.getMentionable('target') as Mentionable;
        } else {
            action = (args[0] ?? 'list').toLowerCase();
            commandName = args[1]?.toLowerCase() ?? null;
            selected =
                ctx.message?.mentions.users.first() ?? ctx.message?.mentions.roles.first() ?? null;
        }

        const validActions = ['list', 'allow', 'deny', 'reset', 'claim', 'transfer'];
        if (!validActions.includes(action)) {
            return await this.reply(client, ctx, this.copy(ctx, 'invalidAction'), true);
        }

        if (action === 'claim' || action === 'transfer') {
            return await this.transferOwnership(client, ctx, action, selected);
        }

        if (action === 'list') {
            const rules = await client.db.permissions.getPermissionRules(guild.id);
            if (rules.length === 0) {
                return await this.reply(client, ctx, this.copy(ctx, 'noRules'));
            }
            const owner = await client.db.guilds.setting(guild.id, 'ownerid');
            const lines = [
                this.copy(ctx, 'ownerLine', {
                    owner: owner ? `<@${owner}>` : this.copy(ctx, 'unclaimed'),
                }),
                ...rules
                    .slice(0, 20)
                    .map(
                        rule =>
                            `${rule.allow ? '✅' : '⛔'} **${rule.command}** — <@${rule.targetId}>`
                    ),
            ];
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.main)
                        .setTitle(this.copy(ctx, 'listTitle'))
                        .setDescription(lines.join('\n')),
                ],
            });
        }

        if (action === 'reset') {
            const removed = await client.db.permissions.clearPermissionRules(
                guild.id,
                commandName ?? undefined
            );
            return await this.reply(
                client,
                ctx,
                this.copy(ctx, removed === 1 ? 'cleared' : 'clearedPlural', { count: removed })
            );
        }

        if (!commandName) {
            return await this.reply(client, ctx, this.copy(ctx, 'nameCommand'), true);
        }
        const command = client.commands.get(commandName);
        if (!command) {
            return await this.reply(
                client,
                ctx,
                this.copy(ctx, 'unknownCommand', { command: commandName }),
                true
            );
        }
        if (!selected) {
            return await this.reply(client, ctx, this.copy(ctx, 'mentionTarget'), true);
        }

        const kind = selected instanceof Role ? 'role' : 'user';
        const rule = await client.db.permissions.setPermissionRule(
            guild.id,
            command.name,
            selected.id,
            kind,
            action === 'allow'
        );
        const subject = selected instanceof Role ? selected.name : `<@${selected.id}>`;
        return await this.reply(
            client,
            ctx,
            this.copy(ctx, 'ruleSet', {
                decision: this.copy(ctx, rule.allow ? 'allowed' : 'denied'),
                command: command.name,
                subject,
            })
        );
    }
}
