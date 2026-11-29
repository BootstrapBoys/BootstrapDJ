import { GuildMember, Message, MessageReplyOptions, PermissionFlagsBits } from 'discord.js';

import type Command from '../../core/Command.js';
import { BootstrapClient, Context, Event } from '../../core/index.js';
import { evaluateCommand, type GateMember } from '../../lib/CommandGate.js';
import { matchPrefixCommand } from '../../lib/PrefixCommand.js';
import { refreshStalePlayer } from '../../lib/PlayerResolver.js';
import { COMMAND_FAILURE_MESSAGE } from '../../lib/reply.js';
import { deleteAfterSeconds } from '../../lib/ResponseMode.js';

function gateMember(member: GuildMember): GateMember {
    return {
        id: member.id,
        roleIds: [...member.roles.cache.keys()],
        hasPermission: (permission: bigint) => member.permissions.has(permission),
        voiceChannel: member.voice.channel
            ? { id: member.voice.channel.id, type: member.voice.channel.type }
            : null,
    };
}

/** Levenshtein distance, bounded by the caller's tolerance. */
function editDistance(left: string, right: string): number {
    const rows = left.length + 1;
    const columns = right.length + 1;
    const table: number[][] = Array.from({ length: rows }, () =>
        Array.from({ length: columns }, () => 0)
    );
    for (let row = 0; row < rows; row++) table[row][0] = row;
    for (let column = 0; column < columns; column++) table[0][column] = column;
    for (let row = 1; row < rows; row++) {
        for (let column = 1; column < columns; column++) {
            const substitution = left[row - 1] === right[column - 1] ? 0 : 1;
            table[row][column] = Math.min(
                table[row - 1][column] + 1,
                table[row][column - 1] + 1,
                table[row - 1][column - 1] + substitution
            );
        }
    }
    return table[left.length][right.length];
}

/**
 * One message's prefix invocation, resolved once and routed on everywhere. The
 * request channel and the command path both read this result, so a rule added
 * here — mapping, custom alias, autocorrect, the bot mention — cannot apply to
 * one and not the other.
 */
interface PrefixRequest {
    /** Arguments after the command word, including any mapping expansion. */
    args: string[];
    /** The command this invocation resolves to; absent means "not a command". */
    command?: Command;
    /** The word as typed, when autocorrect supplied the command. */
    correctedFrom?: string;
    /** Guild settings read for autocorrect; the gate reuses this snapshot. */
    settings: Record<string, string>;
}

export default class MessageCreate extends Event {
    public constructor(client: BootstrapClient, file: string) {
        super(client, file, { name: 'messageCreate' });
    }

    /** Server prefixes are comma-separated; a personal prefix wins ties. */
    private prefixList(guildPrefix: string, userPrefix: string | null): string[] {
        const server = guildPrefix
            .split(',')
            .map(prefix => prefix.trim())
            .filter(Boolean);
        const merged = userPrefix ? [...server, userPrefix] : server;
        return [...new Set(merged)].sort((left, right) => right.length - left.length);
    }

    private closest(input: string): string | null {
        let best: string | null = null;
        let bestDistance = 3;
        for (const name of this.client.commands.keys()) {
            const distance = editDistance(input, name);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = name;
            }
        }
        return best;
    }

    private responder(message: Message<true>) {
        return async (content: string | MessageReplyOptions): Promise<Message> => {
            const sent = await message.reply(content);
            this.client.utils.scheduleDelete(this.client, sent);
            return sent;
        };
    }

    /** Slash invocations leave no user message; mirror that for prefix commands. */
    private async cleanupInvocation(message: Message<true>): Promise<void> {
        await message.delete().catch(() => {});
    }

    /** Built-in command name or built-in alias, as the command path resolves them. */
    private commandFor(name: string): Command | undefined {
        const aliasTarget = this.client.aliases.get(name);
        return (
            this.client.commands.get(name) ??
            (aliasTarget ? this.client.commands.get(aliasTarget) : undefined)
        );
    }

    /**
     * The request channel treats unknown text as a song query; a real command
     * (including a mapping or custom alias) must still reach the normal path.
     * One resolution answers both questions, so the routing decision and the
     * command path cannot drift apart and each lookup runs once per message.
     */
    private async resolveRequest(
        message: Message<true>,
        guildPrefix: string,
        userPrefix: string | null,
        botId: string
    ): Promise<PrefixRequest | null> {
        const match = matchPrefixCommand(message.content, [
            ...this.prefixList(guildPrefix, userPrefix),
            `<@${botId}>`,
            `<@!${botId}>`,
        ]);
        if (!match) return null;

        const args = message.content.slice(match.prefix.length).trim().split(/ +/g);
        let key = args.shift()?.toLowerCase();
        if (!key) return null;

        const settings = await this.client.db.guilds.settings(message.guildId);
        const mapping = await this.client.db.permissions
            .getCommandMapping(message.guildId, key, message.author.id)
            .catch(() => null);
        if (mapping) {
            const expanded = mapping.expansion.trim().split(/ +/g);
            const mapped = expanded.shift()?.toLowerCase();
            if (mapped) {
                key = mapped;
                args.unshift(...expanded);
            }
        }

        let command = this.commandFor(key);
        if (!command) {
            const customAlias = await this.client.db.permissions
                .getCommandAlias(message.guildId, key, message.author.id)
                .catch(() => null);
            if (customAlias) command = this.client.commands.get(customAlias.command);
        }
        if (command) return { args, command, settings };

        if (settings.autocorrect === 'true') {
            const suggestion = this.closest(key);
            const corrected = suggestion ? this.client.commands.get(suggestion) : undefined;
            if (suggestion && corrected) {
                return { args, command: corrected, correctedFrom: key, settings };
            }
        }
        return { args, settings };
    }

    public async run(message: Message): Promise<unknown> {
        if (message.author.bot || !message.inGuild()) return;
        const me = message.guild.members.me;
        const member = message.member;
        const botId = this.client.user?.id;
        if (!me || !member || !botId) return;

        const reply = this.responder(message);
        const guild = await this.client.db.guilds.get(message.guildId);
        if (!guild) return;

        const userPrefix = await this.client.db.users.prefix(message.guildId, message.author.id);
        const setup = await this.client.db.setup.getSetup(message.guildId);
        const request = await this.resolveRequest(message, guild.prefix, userPrefix, botId);
        if (setup?.textId === message.channelId && !request?.command) {
            return this.client.emit('setupSystem', message);
        }

        if (new RegExp(`^<@!?${botId}>( |)$`).test(message.content)) {
            return await reply({
                content: `Hey, my prefix for this server is \`${guild.prefix}\` Want more info? then do \`${guild.prefix}help\`\nStay Safe, Stay Awesome!`,
            });
        }

        if (!request) return;
        const { args, command, settings, correctedFrom } = request;
        if (!command) return;

        if (correctedFrom) {
            const prefix = guild.prefix.split(',')[0]?.trim() || this.client.config.prefix;
            await reply({
                content: `Corrected \`${prefix}${correctedFrom}\` to \`${prefix}${command.name}\`.`,
            });
        }

        const gate = await evaluateCommand({
            client: this.client,
            command,
            guildId: message.guildId,
            guildName: message.guild.name,
            member: gateMember(member),
            me: gateMember(me),
            channel: message.channel,
            canViewChannel:
                message.channel.permissionsFor(me)?.has(PermissionFlagsBits.ViewChannel) === true,
            settings,
            args,
            isPrefix: true,
            language: settings.language ?? this.client.config.defaultLanguage,
        });
        if (!gate.ok) {
            if (gate.silent) {
                await this.cleanupInvocation(message);
                return;
            }
            if (!gate.response) return;
            if (gate.dm) {
                await message.author.send(gate.response).catch(() => {});
                await this.cleanupInvocation(message);
                return;
            }
            await reply(gate.response);
            await this.cleanupInvocation(message);
            return;
        }

        const ctx = new Context(message, args);
        ctx.setLanguage(settings.language ?? this.client.config.defaultLanguage);
        ctx.deleteAfter = deleteAfterSeconds(settings);
        ctx.setArgs(args);
        void this.client.db.stats.recordCommand(message.guildId, command.name).catch(() => {});

        try {
            await refreshStalePlayer(
                this.client,
                command,
                message.guildId,
                member.voice.channel,
                message.channel
            );
            return await command.run(this.client, ctx, ctx.args);
        } catch (error) {
            this.client.logger.error(error);
            await reply({ content: COMMAND_FAILURE_MESSAGE });
        } finally {
            await this.cleanupInvocation(message);
        }
    }
}
