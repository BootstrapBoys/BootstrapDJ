import type { CommandOptions } from '../core/Command.js';
import type { ApplicationCommandOption, Guild, PermissionsString } from 'discord.js';

import { BootstrapClient, Command, Context, Dispatcher, Song } from '../core/index.js';
import { tr } from './i18nContext.js';
import { resolvePlayer } from './PlayerResolver.js';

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

interface MusicCommandDefinitionBase {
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

function reject(client: BootstrapClient, ctx: Context, key: string): Promise<unknown> {
    return ctx.sendMessage({
        embeds: [client.embed().setColor(client.color.red).setDescription(tr(ctx, key))],
    });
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

    return class extends Command {
        public constructor(client: BootstrapClient) {
            super(client, {
                name: definition.name,
                description: definition.description,
                category: 'music',
                aliases: definition.aliases ?? [],
                cooldown: definition.cooldown ?? 3,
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
                    user: definition.user ?? [],
                },
                slashCommand: definition.slashCommand ?? true,
                ephemeral: definition.ephemeral ?? true,
                defer: definition.defer ?? false,
                options: definition.options ?? [],
            });
        }

        public async run(client: BootstrapClient, ctx: Context, args: string[]): Promise<unknown> {
            const guild = ctx.guild;
            if (!guild) return;

            // Commands that declare no player rule are pure lookups; a stale
            // rebuild would reconnect voice for a command that only reads data.
            const usesPlayer = (definition.voice ?? true) || (definition.active ?? true);
            const player = usesPlayer
                ? await resolvePlayer(
                      client,
                      guild.id,
                      ctx.voiceChannel,
                      guild.channels?.cache?.get(ctx.channelId) ?? null
                  )
                : client.queue.get(guild.id);

            if (!player && (definition.requirePlayer ?? true)) {
                return await reject(client, ctx, 'errors:noPlayer');
            }
            const current = player?.current ?? null;
            if (definition.requireTrack && !current) {
                return await reject(client, ctx, 'longtail:music.nothingPlaying');
            }
            const requireQueue = definition.requireQueue ?? 0;
            if (requireQueue > 0 && (!player || player.queue.length < requireQueue)) {
                return await reject(
                    client,
                    ctx,
                    definition.queueEmptyKey ?? 'longtail:music.queueEmpty'
                );
            }
            return await runCommand({ client, guild, ctx, args, current, player });
        }
    };
}
