import type { CommandOptions } from '../core/Command.js';
import type { ApplicationCommandOption, Guild, PermissionsString } from 'discord.js';

import { BootstrapClient, Command, Context, Dispatcher, Song } from '../core/index.js';
import { tr } from './i18nContext.js';
import { resolvePlayer } from './PlayerResolver.js';
import { replyFail } from './reply.js';

export type MusicRunContext = {
    client: BootstrapClient;
    guild: Guild;
    ctx: Context;
    args: string[];
    /** The dispatcher's current track; non-null when `requireTrack` is declared. */
    current: Song | null;
};

/** A command that declared `requirePlayer: true` always receives a dispatcher. */
export type MusicPlayerRunContext = MusicRunContext & { player: Dispatcher };

/** A command that declared `requireTrack: true` always receives a live track. */
export type MusicTrackRunContext = MusicPlayerRunContext & { current: Song };

/** A command that declared `requirePlayer: false` owns the player lifecycle. */
export type MusicOptionalPlayerRunContext = MusicRunContext & { player: Dispatcher | undefined };

/** Metadata every command on the player surface supplies. */
export interface SurfaceCommandDefinition {
    name: string;
    description: CommandOptions['description'];
    aliases?: string[];
    args?: boolean;
    dj?: boolean;
    active?: boolean;
    cooldown?: number;
    user?: PermissionsString[];
    options?: ApplicationCommandOption[];
    slashCommand?: boolean;
    ephemeral?: boolean;
    defer?: boolean;
    voice?: boolean;
    clientPermissions?: PermissionsString[];
}

/** Constructor defaults a surface factory applies when a command declares none. */
export interface SurfaceCommandDefaults {
    /** `permissions.user` for a command with no requirement of its own. */
    user: PermissionsString[];
    /** Whether a command registers as a slash command when it does not say. */
    slashCommand: boolean;
}

/**
 * Constructor options for one command on the player surface.
 *
 * `category` is deliberately absent: `CommandManager` assigns it from the
 * source folder, which is what Help and `/categories` group by, so a factory
 * constant would only be overwritten. `cooldown` is passed through and left to
 * `Command`'s default when a definition declares none.
 */
export function surfaceCommandOptions(
    definition: SurfaceCommandDefinition,
    defaults: SurfaceCommandDefaults
): CommandOptions {
    return {
        name: definition.name,
        description: definition.description,
        aliases: definition.aliases ?? [],
        cooldown: definition.cooldown,
        args: definition.args ?? false,
        player: {
            voice: definition.voice ?? true,
            dj: definition.dj ?? true,
            active: definition.active ?? true,
            djPerm: null,
        },
        permissions: {
            dev: false,
            client: definition.clientPermissions,
            user: definition.user ?? defaults.user,
        },
        slashCommand: definition.slashCommand ?? defaults.slashCommand,
        ephemeral: definition.ephemeral ?? true,
        defer: definition.defer ?? false,
        options: definition.options ?? [],
    };
}

/**
 * Resolve the dispatcher an invocation may act on. A stale player is rebuilt
 * here; a missing one stays missing so the command owns its own reply.
 */
function commandPlayer(
    client: BootstrapClient,
    ctx: Context,
    guild: Guild
): Promise<Dispatcher | undefined> {
    return resolvePlayer(
        client,
        guild.id,
        ctx.voiceChannel,
        guild.channels?.cache?.get(ctx.channelId) ?? null
    );
}

/** The reply that stops an invocation, or the input its `run` receives. */
export type CommandAdmission<Input> = { reply: unknown } | { input: Input };

export interface SurfaceCommandSpec<Input> {
    /** Constructor options; build them with `surfaceCommandOptions`. */
    options: CommandOptions;
    /** Read or rebuild the dispatcher; pure lookups skip the rebuild. */
    usesPlayer: boolean;
    /** Reply outside a guild; omitted returns silently. */
    noGuild?: (client: BootstrapClient, ctx: Context) => Promise<unknown>;
    /** The command's own preconditions, once the dispatcher is resolved. */
    admit: (
        client: BootstrapClient,
        ctx: Context,
        player: Dispatcher | undefined,
        current: Song | null
    ) => Promise<CommandAdmission<Input>>;
    run: (
        client: BootstrapClient,
        ctx: Context,
        guild: Guild,
        args: string[],
        input: Input
    ) => Promise<unknown>;
}

/**
 * One class scaffold for the player command surface.
 *
 * `defineMusicCommand` and `defineFilterCommand` are the public façades; this
 * is their shared implementation. Guild resolution, the dispatcher lookup and
 * the refusal reply shape live here, so a precondition that applies to either
 * surface is a one-place change.
 */
export function defineSurfaceCommand<Input>(spec: SurfaceCommandSpec<Input>): typeof Command {
    return class extends Command {
        public constructor(client: BootstrapClient) {
            super(client, spec.options);
        }

        public async run(client: BootstrapClient, ctx: Context, args: string[]): Promise<unknown> {
            const guild = ctx.guild;
            if (!guild) {
                if (spec.noGuild) return await spec.noGuild(client, ctx);
                return;
            }
            const player = spec.usesPlayer
                ? await commandPlayer(client, ctx, guild)
                : client.queue.get(guild.id);
            const admission = await spec.admit(client, ctx, player, player?.current ?? null);
            if ('reply' in admission) return await admission.reply;
            return await spec.run(client, ctx, guild, args, admission.input);
        }
    };
}

interface MusicCommandDefinitionBase extends SurfaceCommandDefinition {
    /** Minimum number of queued tracks required before `run`; 0 means none. */
    requireQueue?: number;
    /** Copy for the queue precondition; defaults to `longtail:music.queueEmpty`. */
    queueEmptyKey?: string;
}

export interface MusicCommandDefinition extends MusicCommandDefinitionBase {
    /** Defaults to true; Join/Leave and the play commands opt out. */
    requirePlayer?: true;
    requireTrack?: false;
    run: (input: MusicPlayerRunContext) => Promise<unknown>;
}

export interface MusicTrackCommandDefinition extends MusicCommandDefinitionBase {
    requirePlayer?: true;
    requireTrack: true;
    run: (input: MusicTrackRunContext) => Promise<unknown>;
}

export interface OptionalPlayerMusicCommandDefinition extends MusicCommandDefinitionBase {
    requirePlayer: false;
    requireTrack?: false;
    run: (input: MusicOptionalPlayerRunContext) => Promise<unknown>;
}

export interface OptionalPlayerTrackCommandDefinition extends MusicCommandDefinitionBase {
    requirePlayer: false;
    requireTrack: true;
    run: (input: MusicTrackRunContext) => Promise<unknown>;
}

type ResolvedRunInput = MusicRunContext & {
    player: Dispatcher | undefined;
};

const MUSIC_DEFAULTS: SurfaceCommandDefaults = { user: [], slashCommand: true };

function reject(client: BootstrapClient, ctx: Context, key: string): Promise<unknown> {
    return replyFail(client, ctx, tr(ctx, key));
}

/**
 * Build a standard music command from one behavior function.
 *
 * Guild resolution, player lookup, permission metadata, preconditions and slash
 * plumbing are identical across the control surface; this factory keeps those
 * concerns in one place and leaves each file responsible only for its action.
 */
export function defineMusicCommand(definition: MusicCommandDefinition): typeof Command;
export function defineMusicCommand(definition: MusicTrackCommandDefinition): typeof Command;
export function defineMusicCommand(
    definition: OptionalPlayerMusicCommandDefinition
): typeof Command;
export function defineMusicCommand(
    definition: OptionalPlayerTrackCommandDefinition
): typeof Command;
export function defineMusicCommand(
    definition:
        | MusicCommandDefinition
        | MusicTrackCommandDefinition
        | OptionalPlayerMusicCommandDefinition
        | OptionalPlayerTrackCommandDefinition
): typeof Command {
    const runCommand = definition.run as unknown as (input: ResolvedRunInput) => Promise<unknown>;
    // Commands that declare no player rule are pure lookups; a stale rebuild
    // would reconnect voice for a command that only reads data.
    const usesPlayer = (definition.voice ?? true) || (definition.active ?? true);

    return defineSurfaceCommand<{ player: Dispatcher | undefined; current: Song | null }>({
        options: surfaceCommandOptions(definition, MUSIC_DEFAULTS),
        usesPlayer,
        admit: async (client, ctx, player, current) => {
            if (!player && (definition.requirePlayer ?? true)) {
                return { reply: await reject(client, ctx, 'errors:noPlayer') };
            }
            if (definition.requireTrack && !current) {
                return { reply: await reject(client, ctx, 'longtail:music.nothingPlaying') };
            }
            const requireQueue = definition.requireQueue ?? 0;
            if (requireQueue > 0 && (!player || player.queue.length < requireQueue)) {
                return {
                    reply: await reject(
                        client,
                        ctx,
                        definition.queueEmptyKey ?? 'longtail:music.queueEmpty'
                    ),
                };
            }
            return { input: { player, current } };
        },
        run: async (client, ctx, guild, args, { player, current }) =>
            await runCommand({ client, guild, ctx, args, current, player }),
    });
}
