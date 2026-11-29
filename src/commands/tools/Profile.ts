import { ApplicationCommandOptionType } from 'discord.js';

import { BootstrapClient, Command, Context } from '../../core/index.js';
import { tr } from '../../lib/i18nContext.js';

const HEX = /^#?[0-9a-f]{6}$/i;

/** The partial profile write a field performs for an accepted value. */
type ProfileUpdate = Parameters<BootstrapClient['db']['users']['saveProfile']>[1];

/** Rejection copy plus the guard that produces it. */
interface FieldCheck {
    /** Catalog key for the reply when the value is rejected. */
    error: string;
    /** `true` when the raw value is acceptable. */
    valid: (value: string) => boolean;
}

interface ProfileField {
    /** Accepted key: the slash choice, the description entry and the reply's `{{key}}`. */
    key: string;
    /** Guard and its copy; a field without one accepts any value. */
    check?: FieldCheck;
    /** The write for an accepted value. */
    write: (value: string) => ProfileUpdate;
    /** The value `clear` restores. */
    reset: () => ProfileUpdate;
}

const TRUE_VALUES = ['true', 'yes', 'on', '1'];

const atMost = (length: number, error: string): FieldCheck => ({
    error,
    valid: value => value.length <= length,
});

const oneOf = (values: readonly string[], error: string, ignoreCase = false): FieldCheck => ({
    error,
    valid: value => values.includes(ignoreCase ? value.toLowerCase() : value),
});

/**
 * The one field list: it builds the `key` choices and description, the `set`
 * dispatch with its validation copy, and the `clear` defaults, so a new field
 * is one row. Order is the choice order the slash command presents.
 */
const PROFILE_FIELDS: readonly ProfileField[] = [
    {
        key: 'color',
        check: { error: 'commands:profile.hex', valid: value => HEX.test(value) },
        write: value => ({ color: value.startsWith('#') ? value : `#${value}` }),
        reset: () => ({ color: null }),
    },
    {
        key: 'bio',
        check: atMost(200, 'commands:profile.bioLimit'),
        write: value => ({ bio: value || null }),
        reset: () => ({ bio: null }),
    },
    {
        key: 'privacy',
        check: oneOf(['public', 'private'], 'commands:profile.privacyValue'),
        write: value => ({ privacy: value }),
        reset: () => ({ privacy: 'public' }),
    },
    {
        key: 'visible',
        write: value => ({ visible: TRUE_VALUES.includes(value.toLowerCase()) }),
        reset: () => ({ visible: true }),
    },
    {
        key: 'background',
        check: atMost(200, 'commands:profile.backgroundLimit'),
        write: value => ({ background: value || null }),
        reset: () => ({ background: null }),
    },
    {
        key: 'avatarshape',
        check: oneOf(['circle', 'square', 'rounded'], 'commands:profile.avatarShapeValue', true),
        write: value => ({ avatarShape: value.toLowerCase() }),
        reset: () => ({ avatarShape: null }),
    },
    {
        key: 'avatarborder',
        check: atMost(50, 'commands:profile.borderLimit'),
        write: value => ({ avatarBorder: value || null }),
        reset: () => ({ avatarBorder: null }),
    },
    {
        key: 'servervisible',
        write: value => ({ serverVisible: TRUE_VALUES.includes(value.toLowerCase()) }),
        reset: () => ({ serverVisible: true }),
    },
];

const PROFILE_RESET = PROFILE_FIELDS.reduce<ProfileUpdate>(
    (reset, field) => Object.assign(reset, field.reset()),
    {}
);

const PROFILE_CHOICES = PROFILE_FIELDS.map(({ key }) => ({ name: key, value: key }));

const PROFILE_FIELD_HELP = `Field: ${PROFILE_FIELDS.map(({ key }) => key).join(', ')}`;

export default class Profile extends Command {
    constructor(client: BootstrapClient) {
        super(client, {
            name: 'profile',
            description: {
                content: 'View or customize a BootstrapDJ profile',
                usage: 'profile [view|set|clear] [key] [value]',
                examples: ['profile', 'profile set color #ff8800', 'profile set bio Music first'],
            },
            category: 'info',
            aliases: ['profiles'],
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
                    description: 'View, set, or clear profile fields',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                    choices: [
                        { name: 'view', value: 'view' },
                        { name: 'set', value: 'set' },
                        { name: 'clear', value: 'clear' },
                    ],
                },
                {
                    name: 'key',
                    description: PROFILE_FIELD_HELP,
                    type: ApplicationCommandOptionType.String,
                    required: false,
                    choices: PROFILE_CHOICES,
                },
                {
                    name: 'value',
                    description: 'New value',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                },
                {
                    name: 'user',
                    description: 'Profile to view',
                    type: ApplicationCommandOptionType.User,
                    required: false,
                },
            ],
        });
    }

    private option(ctx: Context, name: string, index: number): string | null {
        if (ctx.isInteraction && ctx.interaction)
            return ctx.interaction.options.getString(name) ?? null;
        return ctx.args[index] ?? null;
    }

    /** Prefix values are free text; `profile set bio Music first` is one value. */
    private value(ctx: Context): string {
        if (ctx.isInteraction && ctx.interaction) {
            return (ctx.interaction.options.getString('value') ?? '').trim();
        }
        return ctx.args.slice(2).join(' ').trim();
    }

    public async run(client: BootstrapClient, ctx: Context): Promise<unknown> {
        const author = ctx.author;
        if (!author) return;
        const action = (this.option(ctx, 'action', 0) ?? 'view').toLowerCase();
        const key = (this.option(ctx, 'key', 1) ?? '').toLowerCase();
        const value = this.value(ctx);

        if (action === 'view') {
            const target =
                (ctx.isInteraction && ctx.interaction?.options.getUser('user')) ||
                ctx.message?.mentions.users.first() ||
                author;
            const profile = await client.db.users.profile(target.id);
            if (
                target.id !== author.id &&
                (!profile || profile.privacy === 'private' || !profile.visible)
            ) {
                return await ctx.sendMessage({
                    embeds: [
                        client
                            .embed()
                            .setColor(client.color.red)
                            .setDescription(tr(ctx, 'commands:profile.private')),
                    ],
                });
            }
            const color =
                profile?.color && HEX.test(profile.color) ? profile.color.replace(/^#/, '') : null;
            const embed = client
                .embed()
                .setColor(color ? `#${color}` : client.color.main)
                .setAuthor({ name: target.username, iconURL: target.displayAvatarURL() })
                .setDescription(profile?.bio || tr(ctx, 'commands:profile.noBio'))
                .addFields(
                    {
                        name: tr(ctx, 'commands:profile.visibility'),
                        value:
                            profile?.visible === false
                                ? tr(ctx, 'commands:profile.hidden')
                                : tr(ctx, 'commands:profile.visible'),
                        inline: true,
                    },
                    {
                        name: tr(ctx, 'commands:profile.privacy'),
                        value: profile?.privacy ?? 'public',
                        inline: true,
                    },
                    {
                        name: tr(ctx, 'commands:profile.serverVisible'),
                        value:
                            profile?.serverVisible === false
                                ? tr(ctx, 'commands:profile.no')
                                : tr(ctx, 'commands:profile.yes'),
                        inline: true,
                    },
                    {
                        name: tr(ctx, 'commands:profile.avatarShape'),
                        value: profile?.avatarShape ?? 'circle',
                        inline: true,
                    }
                );
            return await ctx.sendMessage({ embeds: [embed] });
        }

        if (action === 'clear') {
            await client.db.users.saveProfile(author.id, PROFILE_RESET);
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.green)
                        .setDescription(tr(ctx, 'commands:profile.reset')),
                ],
            });
        }

        if (!key) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'commands:profile.chooseField')),
                ],
            });
        }
        const field = PROFILE_FIELDS.find(entry => entry.key === key);
        if (!field) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, 'commands:profile.unknown')),
                ],
            });
        }
        if (field.check && !field.check.valid(value)) {
            return await ctx.sendMessage({
                embeds: [
                    client
                        .embed()
                        .setColor(client.color.red)
                        .setDescription(tr(ctx, field.check.error)),
                ],
            });
        }
        await client.db.users.saveProfile(author.id, field.write(value));
        return await ctx.sendMessage({
            embeds: [
                client
                    .embed()
                    .setColor(client.color.green)
                    .setDescription(tr(ctx, 'commands:profile.updated', { key })),
            ],
        });
    }
}
