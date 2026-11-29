import type BootstrapClient from '../core/BootstrapClient.js';
import type Command from '../core/Command.js';
import type Context from '../core/Context.js';
import { translate } from './i18n.js';
import {
    ChannelType,
    Collection,
    EmbedBuilder,
    GuildMember,
    PermissionFlagsBits,
    type PermissionsString,
} from 'discord.js';

/** The parts of a guild member the gate needs, kept structural for tests. */
export interface GateMember {
    id: string;
    roleIds: readonly string[];
    hasPermission(permission: PermissionsString | bigint): boolean;
    voiceChannel: { id: string; type: ChannelType } | null;
}

export interface GateChannel {
    id: string;
    isThread(): boolean;
}

export interface GateInput {
    client: BootstrapClient;
    command: Command;
    guildId: string;
    guildName: string;
    member: GateMember;
    me: GateMember;
    channel: GateChannel;
    canViewChannel: boolean;
    settings: Record<string, string>;
    args: readonly string[];
    isPrefix: boolean;
    /** Resolved guild locale; defaults to the process fallback. */
    language?: string;
}

export interface GateResponse {
    content?: string;
    embeds?: EmbedBuilder[];
}

export type GateResult =
    | { ok: true }
    | {
          ok: false;
          response?: GateResponse;
          /** A silent refusal (missing ViewChannel or failed dev check). */
          silent?: boolean;
          /** Reply by DM instead of in the channel/message. */
          dm?: boolean;
      };

function deny(content: string): GateResult {
    return { ok: false, response: { content } };
}

/**
 * Charge the cooldown bucket for one command and member.
 *
 * The bucket key is the resolved command, not the typed token, so `!skip`,
 * `!s` and `/skip` all spend the same cooldown. Returns the seconds left when
 * the member is refused, or `null` once the invocation is charged. Callers
 * charge this as the gate's last step, so no refusal can burn a cooldown.
 */
function chargeCooldown(
    client: BootstrapClient,
    command: Command,
    memberId: string
): number | null {
    const timestamps = client.cooldown.get(command.name) ?? new Collection<string, number>();
    client.cooldown.set(command.name, timestamps);

    const now = Date.now();
    const cooldownAmount = Math.floor(command.cooldown) * 1000;
    if (timestamps.has(memberId)) {
        const expiresAt = (timestamps.get(memberId) ?? now) + cooldownAmount;
        const timeLeft = (expiresAt - now) / 1000;
        if (timeLeft > 0.9) return timeLeft;
    }

    timestamps.set(memberId, now);
    setTimeout(() => timestamps.delete(memberId), cooldownAmount);
    return null;
}

/**
 * Developer access fails closed. A missing, empty or malformed owner list
 * grants dev-only commands to nobody, so a broken `OWNER_IDS` can never expose
 * `eval`, `shutdown` or `reload`.
 */
export function isOwner(memberId: string, owners: readonly string[] | null | undefined): boolean {
    return Array.isArray(owners) && owners.length > 0 && owners.includes(memberId);
}

/**
 * Evaluate all pre-execution checks shared by MessageCreate and
 * InteractionCreate. Replies stay in the adapters so prefix output keeps its
 * auto-delete behaviour and slash output keeps its ephemeral flag.
 */
export async function evaluateCommand(input: GateInput): Promise<GateResult> {
    const { client, command, guildId, member, me, channel, settings, args } = input;
    const language = input.language ?? client.config.defaultLanguage;
    const t = (key: string, variables: Record<string, string | number> = {}): string =>
        translate(key, language, variables);
    const manageGuild = member.hasPermission(PermissionFlagsBits.ManageGuild);

    if (command.player?.voice) {
        const preferred = await client.preferredBotStatus(guildId);
        if (!preferred.allowed) {
            return deny(
                t('errors:gate.preferredBot', {
                    name: preferred.name ?? 'the preferred bot',
                })
            );
        }
    }

    if (settings.locked === 'true' && !manageGuild) {
        return deny(t('errors:gate.locked'));
    }

    const permitted = await client.db.permissions.isCommandAllowed(
        guildId,
        command.name,
        member.id,
        [...member.roleIds]
    );
    if (!permitted) return deny(t('errors:gate.notAllowed'));

    if (settings.allowthreads === 'false' && channel.isThread()) {
        return deny(t('errors:gate.threads'));
    }

    if (
        (settings.disabledcommands ?? '')
            .split(',')
            .map(name => name.trim().toLowerCase())
            .filter(Boolean)
            .includes(command.name)
    ) {
        return deny(t('errors:gate.disabled', { command: command.name }));
    }

    if (settings.commandchannel && settings.commandchannel !== channel.id) {
        return deny(t('errors:gate.commandChannel', { channel: settings.commandchannel }));
    }

    if (settings.voicechannel && member.voiceChannel?.id !== settings.voicechannel) {
        return deny(t('errors:gate.voiceChannel', { channel: settings.voicechannel }));
    }

    // No reply is possible in a channel the bot cannot see.
    if (!input.canViewChannel) return { ok: false, silent: true };

    if (!me.hasPermission(PermissionFlagsBits.SendMessages)) {
        return {
            ok: false,
            dm: true,
            response: {
                content: t('errors:gate.noSendMessages', {
                    guild: input.guildName,
                    channel: channel.id,
                }),
            },
        };
    }

    if (!me.hasPermission(PermissionFlagsBits.EmbedLinks)) {
        return deny(t('errors:gate.noEmbedLinks'));
    }

    for (const permission of command.permissions.client) {
        if (!me.hasPermission(permission)) {
            return deny(t('errors:gate.clientPermissions'));
        }
    }

    for (const permission of command.permissions.user) {
        if (!member.hasPermission(permission)) {
            return deny(t('errors:gate.userPermissions'));
        }
    }

    if (command.permissions.dev && !isOwner(member.id, client.config.owners)) {
        return { ok: false, silent: true };
    }

    if (command.player) {
        if (command.player.voice) {
            if (!member.voiceChannel) {
                return deny(t('errors:gate.voiceRequired', { command: command.name }));
            }
            if (!me.hasPermission(PermissionFlagsBits.Connect)) {
                return deny(t('errors:gate.noConnect', { command: command.name }));
            }
            if (!me.hasPermission(PermissionFlagsBits.Speak)) {
                return deny(t('errors:gate.noSpeak', { command: command.name }));
            }
            if (
                member.voiceChannel.type === ChannelType.GuildStageVoice &&
                !me.hasPermission(PermissionFlagsBits.RequestToSpeak)
            ) {
                return deny(t('errors:gate.noRequestToSpeak', { command: command.name }));
            }
            if (me.voiceChannel && me.voiceChannel.id !== member.voiceChannel.id) {
                return deny(
                    t('errors:gate.wrongVoice', {
                        channel: me.voiceChannel.id,
                        command: command.name,
                    })
                );
            }
        }

        if (command.player.active) {
            const player = client.queue.get(guildId);
            if (!player?.current) return deny(t('errors:gate.nothingPlaying'));
        }

        if (command.player.dj) {
            const dj = await client.db.permissions.getDj(guildId);
            if (dj && dj.mode) {
                const djRole = await client.db.permissions.getRoles(guildId);
                // `getRoles` returns an array; an empty array is truthy and
                // used to fall through to the misleading role-missing reply.
                if (!djRole.length) return deny(t('errors:gate.djRoleMissing'));
                const hasDjRole = djRole.some(role => member.roleIds.includes(role.roleId));
                if (!hasDjRole && !manageGuild) {
                    return deny(t('errors:gate.djRoleRequired'));
                }
            }
        }
    }

    // Discord enforces required slash options itself; only prefix needs this.
    if (input.isPrefix && command.args && !args.length) {
        const embed = client
            .embed()
            .setColor(client.color.red)
            .setTitle(t('errors:gate.missingTitle'))
            .setDescription(
                t('errors:gate.missingDescription', {
                    command: command.name,
                    examples: command.description.examples
                        ? command.description.examples.join('\n')
                        : 'None',
                })
            )
            .setFooter({ text: t('errors:gate.missingFooter') });
        return { ok: false, response: { embeds: [embed] } };
    }

    if (args.some(arg => arg.includes('@everyone') || arg.includes('@here'))) {
        return deny(t('errors:gate.everyone'));
    }

    // Charged last: every refusal above answers without spending the member's
    // cooldown, so a refused message can never block the next command.
    const cooldownLeft = chargeCooldown(client, command, member.id);
    if (cooldownLeft !== null) {
        return deny(
            t('errors:gate.cooldown', {
                seconds: cooldownLeft.toFixed(1),
                command: command.name,
            })
        );
    }

    return { ok: true };
}

/** Reduce a resolved guild member to the fields the gate reads. */
function toGateMember(member: GuildMember): GateMember {
    return {
        id: member.id,
        roleIds: [...member.roles.cache.keys()],
        hasPermission: permission => member.permissions.has(permission),
        voiceChannel: member.voice.channel
            ? { id: member.voice.channel.id, type: member.voice.channel.type }
            : null,
    };
}

/**
 * The gate for a command reached from inside another command's `run`.
 *
 * The gateway adapters gate their own invocations; `/utility` and `/filter`
 * forward to a page or filter command, and without this the target's own
 * disabled-command, cooldown and permission metadata would never run. Both
 * adapters only dispatch cached guild invocations, so the member guard covers
 * structural callers rather than a reachable transport.
 */
async function evaluateForwardedCommand(
    client: BootstrapClient,
    command: Command,
    ctx: Context,
    args: string[]
): Promise<GateResult> {
    const guild = ctx.guild;
    const member = ctx.member instanceof GuildMember ? ctx.member : null;
    const me = guild?.members.me ?? null;
    const channel = ctx.channel;
    if (!guild || !member || !me || !channel || !('permissionsFor' in channel)) {
        return { ok: true };
    }

    const settings = await client.db.guilds.settings(guild.id);
    return await evaluateCommand({
        client,
        command,
        guildId: guild.id,
        guildName: guild.name,
        member: toGateMember(member),
        me: toGateMember(me),
        channel,
        canViewChannel: channel.permissionsFor(me)?.has(PermissionFlagsBits.ViewChannel) === true,
        settings,
        args,
        isPrefix: !ctx.isInteraction,
        language: settings.language ?? client.config.defaultLanguage,
    });
}

/**
 * Run a forwarded command through the shared gate.
 *
 * A refusal is answered through the forwarding Context, which already carries
 * the transport's reply rules (ephemeral for slash, auto-delete for prefix),
 * so a router never needs its own refusal rendering.
 */
export async function runGatedCommand(
    client: BootstrapClient,
    command: Command,
    ctx: Context,
    args: string[]
): Promise<unknown> {
    const gate = await evaluateForwardedCommand(client, command, ctx, args);
    if (!gate.ok) {
        if (gate.silent || !gate.response) return;
        if (gate.dm) {
            await ctx.author?.send(gate.response).catch(() => {});
            return;
        }
        return await ctx.sendMessage(gate.response);
    }
    return await command.run(client, ctx, args);
}
