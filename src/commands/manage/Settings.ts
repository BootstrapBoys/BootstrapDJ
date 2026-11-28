import { ApplicationCommandOptionType } from 'discord.js';

import { BootstrapClient, Command, Context } from '../../core/index.js';
import { readBooleanOption } from '../../core/Context.js';
import { type ArgumentContract, readArguments } from '../../lib/commandArguments.js';
import {
    AUTOPLAY_FIELDS,
    availableLanguages,
    DEFAULTS,
    describeSettingAcceptance,
    isAutoplaySource,
    isKnownSetting,
    MAX_SETTING_VALUE_LENGTH,
    normalizeSettingEnum,
    resolveAutoplaySeeds,
    SettingValidationError,
    splitSeeds,
    validateSetting,
} from '../../lib/SettingsSchema.js';
import { tr } from '../../lib/i18nContext.js';

type Field = { key: string; value: string; reset: boolean };
type ArgumentField = 'key' | 'value';

/**
 * The key is the first word and the value is everything after it; `reset` is a
 * boolean option whose prefix form is the `reset` keyword in the key position.
 */
const SETTINGS_ARGUMENTS: ArgumentContract<ArgumentField> = {
    layouts: {
        default: [
            { name: 'key', at: 0, lower: true },
            { name: 'value', at: 'rest' },
        ],
    },
};

export default class Settings extends Command {
    public constructor(client: BootstrapClient) {
        super(client, {
            name: 'settings',
            description: {
                content: 'View or change per-guild bot settings',
                usage: 'settings [key] [value]',
                examples: ['settings', 'settings defaultvolume 80'],
            },
            category: 'config',
            aliases: ['config', 'guildsettings'],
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
                    name: 'key',
                    description: 'Setting name; omit to list all',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                },
                {
                    name: 'value',
                    description: 'New value; omit to inspect the setting',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                },
                {
                    name: 'reset',
                    description: 'Reset every setting for this guild',
                    type: ApplicationCommandOptionType.Boolean,
                    required: false,
                },
            ],
        });
    }

    private read(ctx: Context, args: string[]): Field {
        const input = readArguments(ctx, args, SETTINGS_ARGUMENTS);
        return {
            key: input.get('key'),
            value: input.get('value'),
            reset: readBooleanOption(ctx, 'reset', () => input.get('key') === 'reset') ?? false,
        };
    }

    private fail(client: BootstrapClient, ctx: Context, text: string): Promise<unknown> {
        return ctx.sendMessage({
            embeds: [client.embed().setColor(client.color.red).setDescription(text)],
        });
    }

    /** Reply copy for a value the shared validator refused. */
    private invalidValue(ctx: Context, key: string): string {
        if (key === 'ephemeral') return this.copy(ctx, 'ephemeralInvalid');
        if (key === 'language') {
            return this.copy(ctx, 'languageChoices', { languages: availableLanguages() });
        }
        return this.copy(ctx, 'invalidValue', {
            key,
            accepted: describeSettingAcceptance(key),
        });
    }

    private copy(
        ctx: Context,
        key: string,
        variables: Record<string, string | number> = {}
    ): string {
        return tr(ctx, `longtail:settings.${key}`, variables);
    }

    private async overview(
        client: BootstrapClient,
        ctx: Context,
        guildId: string
    ): Promise<unknown> {
        const values = await client.db.getGuildSettings(guildId);
        const autoplay = await client.db.getAutoplaySetting(guildId).catch(() => null);
        const lines = Object.entries(DEFAULTS)
            .filter(([name]) => name !== 'autoplaysource' && name !== 'autoplayseeds')
            .map(([name, fallback]) => {
                const current = values[name] ?? fallback;
                return `**${name}**: \`${current}\`${values[name] ? '' : this.copy(ctx, 'defaultSuffix')}`;
            });
        lines.push(
            `**autoplaysource**: \`${autoplay?.source ?? this.copy(ctx, 'sourceEnv')}\``,
            `**autoplayseeds**: \`${autoplay?.seeds || client.config.autoplaySeeds.join(', ') || this.copy(ctx, 'none')}\``
        );
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.main)
                    .setTitle(this.copy(ctx, 'guildTitle'))
                    .setDescription(lines.join('\n')),
            ],
        });
    }

    private async autoplay(
        client: BootstrapClient,
        ctx: Context,
        guildId: string,
        key: string,
        value: string
    ): Promise<unknown> {
        const current = await client.db.getAutoplaySetting(guildId).catch(() => null);
        // The reset form carries no value, so it must be handled before the
        // status branch: `settings autoplayreset` used to print the status and
        // never delete the override.
        if (key === 'autoplayreset') {
            await client.db.deleteAutoplaySetting(guildId);
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.green)
                        .setDescription(this.copy(ctx, 'autoplayRemoved')),
                ],
            });
        }

        if (!value) {
            const source = current?.source ?? this.copy(ctx, 'sourceEnv');
            const seeds =
                current?.seeds || client.config.autoplaySeeds.join(', ') || this.copy(ctx, 'none');
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.main)
                        .setTitle(this.copy(ctx, 'autoplayTitle'))
                        .setDescription(
                            `**${this.copy(ctx, 'sourceLabel')}**: \`${source}\`\n**${this.copy(ctx, 'seedsLabel')}**: \`${seeds}\`\n**${this.copy(ctx, 'legacyLabel')}**: \`${
                                client.config.autoplaySeed || this.copy(ctx, 'none')
                            }\``
                        ),
                ],
            });
        }

        if (key === 'autoplaysource') {
            const source = normalizeSettingEnum(value);
            if (!isAutoplaySource(source)) {
                return await this.fail(client, ctx, this.copy(ctx, 'sourceInvalid'));
            }
            await client.db.setAutoplaySetting(guildId, {
                source,
                seeds: resolveAutoplaySeeds(undefined, current?.seeds, client.config.autoplaySeeds),
            });
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.green)
                        .setDescription(this.copy(ctx, 'sourceSet', { source })),
                ],
            });
        }

        const seeds = splitSeeds(value);
        if (seeds.length === 0) return await this.fail(client, ctx, this.copy(ctx, 'provideSeed'));
        await client.db.setAutoplaySetting(guildId, { source: 'curated', seeds: seeds.join(', ') });
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.green)
                    .setDescription(this.copy(ctx, 'seedsSet', { seeds: seeds.join(', ') })),
            ],
        });
    }

    public async run(client: BootstrapClient, ctx: Context, args: string[]): Promise<unknown> {
        const guild = ctx.guild;
        if (!guild) return;
        const field = this.read(ctx, args);

        if (field.reset) {
            const removed = await client.db.resetGuildSettings(guild.id);
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.green)
                        .setDescription(
                            this.copy(ctx, removed === 1 ? 'resetOne' : 'resetMany', {
                                count: removed,
                            })
                        ),
                ],
            });
        }

        if (!field.key) return await this.overview(client, ctx, guild.id);
        if (!isKnownSetting(field.key)) {
            return await this.fail(
                client,
                ctx,
                this.copy(ctx, 'unknownSetting', { keys: Object.keys(DEFAULTS).join(', ') })
            );
        }

        const key = field.key;
        if (AUTOPLAY_FIELDS.has(key)) {
            return await this.autoplay(client, ctx, guild.id, key, field.value);
        }

        if (!field.value) {
            const current = (await client.db.getGuildSetting(guild.id, key)) ?? DEFAULTS[key];
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.main)
                        .setDescription(`**${key}**: \`${current}\``),
                ],
            });
        }

        if (field.value.length > MAX_SETTING_VALUE_LENGTH)
            return await this.fail(client, ctx, this.copy(ctx, 'valueTooLong'));

        let value: string;
        try {
            value = validateSetting(key, field.value);
        } catch (error) {
            if (!(error instanceof SettingValidationError)) throw error;
            return await this.fail(client, ctx, this.invalidValue(ctx, key));
        }

        await client.db.setGuildSetting(guild.id, key, value);
        // The confirmation must be written in the language just selected.
        if (key === 'language') ctx.setLanguage(value);
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.green)
                    .setDescription(this.copy(ctx, 'setValue', { key, value })),
            ],
        });
    }
}
