import type { Channel, Guild } from 'discord.js';
import type { Node } from 'shoukaku';

import type Dispatcher from '../Dispatcher.js';
import type { BootstrapClient } from '../index.js';
import type { PlaybackLoggerPort } from './PlaybackEngine.js';

/**
 * Playback fields that survive a player rebuild on another Lavalink node. This
 * list is the single declaration of that state: the snapshot copies exactly
 * these keys and the restore writes every key it does not handle itself back in
 * bulk, so a new resumable field costs one line here instead of an edit to a
 * mirror interface, the snapshot and the restore.
 */
const RESUMABLE_KEYS = [
    'current',
    'queue',
    'history',
    'previous',
    'loop',
    'autoplay',
    'seed',
    'seeds',
    'filters',
    'filterValues',
    'leaveOnEnd',
    'pauseWhenEmpty',
    'dashboardMode',
    'dashboardVoiceChannelId',
    'paused247',
    'skipRecentRecording',
    'pendingDefaultShuffle',
    'volume',
    'paused',
] as const;

type ResumableKey = (typeof RESUMABLE_KEYS)[number];

/** Playback state that survives a player rebuild on another Lavalink node. */
export type ResumableState = Pick<Dispatcher, ResumableKey> & { position: number };

/**
 * Detach the containers the old dispatcher clears during teardown; tracks and
 * scalars are carried by reference.
 */
function carriedValue<K extends ResumableKey>(key: K, value: Dispatcher[K]): Dispatcher[K] {
    if (Array.isArray(value)) return value.slice() as Dispatcher[K];
    if (key === 'filterValues') {
        return { ...(value as Dispatcher['filterValues']) } as Dispatcher[K];
    }
    return value;
}

export type SpawnDispatcher = (
    guild: Guild,
    voice: Channel,
    channel: Channel,
    node: Node
) => Promise<Dispatcher>;

/**
 * Moves one guild's playback to another Lavalink node: sample the position
 * before teardown, destroy the old player while preserving the saved session,
 * spawn the replacement, transfer queue/current/history once and resume at the
 * sampled position. A failed rebuild returns null and leaves the old saved
 * session intact so a later attempt can recover it.
 */
export class NodeMigrator {
    private readonly moving = new Set<string>();

    public constructor(
        private readonly client: BootstrapClient,
        private readonly spawn: SpawnDispatcher,
        private readonly logger: PlaybackLoggerPort
    ) {}

    public snapshot(dispatcher: Dispatcher): ResumableState {
        const state = {} as ResumableState;
        for (const key of RESUMABLE_KEYS) {
            Object.assign(state, { [key]: carriedValue(key, dispatcher[key]) });
        }
        state.position =
            dispatcher.resumePosition ??
            (Number.isFinite(dispatcher.player.position) ? dispatcher.player.position : 0);
        return state;
    }

    public async rebuild(
        dispatcher: Dispatcher,
        node: Node | undefined
    ): Promise<Dispatcher | null> {
        if (this.moving.has(dispatcher.guildId)) return null;
        this.moving.add(dispatcher.guildId);
        try {
            return await this.doRebuild(dispatcher, node);
        } finally {
            this.moving.delete(dispatcher.guildId);
        }
    }

    private async doRebuild(
        dispatcher: Dispatcher,
        node: Node | undefined
    ): Promise<Dispatcher | null> {
        if (!node || !dispatcher.channelId || !dispatcher.voiceId) {
            this.logger.warn(
                `[queue] cannot rebuild ${dispatcher.guildId}: node=${Boolean(node)} text=${Boolean(
                    dispatcher.channelId
                )} voice=${Boolean(dispatcher.voiceId)}`
            );
            return null;
        }
        const guild = this.client.guilds.cache.get(dispatcher.guildId);
        const voice = guild?.channels.cache.get(dispatcher.voiceId);
        const channel = guild?.channels.cache.get(dispatcher.channelId);
        if (!guild || !voice || !channel) {
            this.logger.warn(
                `[queue] cannot rebuild ${dispatcher.guildId}: guild=${Boolean(guild)} voice=${Boolean(voice)} channel=${Boolean(channel)}`
            );
            return null;
        }

        const state = this.snapshot(dispatcher);
        this.logger.info(
            `[queue] rebuilding ${dispatcher.guildId} on "${node.name}" (was "${dispatcher.player.node?.name}")`
        );
        await dispatcher.destroyAndWait(true);

        let rebuilt: Dispatcher | null = null;
        try {
            rebuilt = await this.spawn(guild, voice, channel, node);
            // `current` heads the new queue, `paused` is restored only after
            // the resume proves it took, and `volume` goes through the player.
            const { current, queue, volume, paused, position, ...carried } = state;
            Object.assign(rebuilt, carried);
            rebuilt.current = null;
            rebuilt.queue = current ? [current, ...queue] : queue;
            // Awaited so the default volume applied by the spawn cannot land
            // after the migrated volume and silently overwrite it.
            await rebuilt.player.setGlobalVolume(volume).catch(error => {
                this.logger.warn(`[queue] could not restore volume on ${node.name}: ${error}`);
            });
            this.client.shoukaku.emitPlayerEvent('playerCreate', rebuilt.player);

            let resumedAt = 0;
            if (current) {
                await rebuilt.play();
                if (position > 1000 && rebuilt.player.track) {
                    try {
                        await rebuilt.player.seekTo(position);
                        resumedAt = position;
                    } catch (error) {
                        this.logger.warn(`[queue] seek to ${position}ms failed: ${error}`);
                    }
                }
                if (paused) {
                    try {
                        await rebuilt.player.setPaused(true);
                        rebuilt.paused = true;
                    } catch (error) {
                        this.logger.warn(`[queue] could not restore paused state: ${error}`);
                    }
                }
                rebuilt.resumePosition = null;
            }
            this.logger.info(
                `[queue] moved ${guild.id} to "${node.name}" (${queue.length} queued${
                    resumedAt ? `, resumed at ${Math.round(resumedAt / 1000)}s` : ''
                })`
            );
            return rebuilt;
        } catch (error) {
            // The old player is already gone. A replacement that failed midway
            // must not stay registered with a half-restored queue, or the next
            // command sees a live dispatcher that cannot play. Keep the saved
            // session so a later boot/lease tick can retry.
            if (rebuilt) {
                try {
                    rebuilt.destroy(true);
                } catch (cleanupError) {
                    this.logger.warn(
                        `[queue] could not clean up failed rebuild for ${guild.id}: ${cleanupError}`
                    );
                }
            }
            this.logger.error(
                `[queue] could not move ${guild.id} to "${node.name}": ${error} (saved session kept)`
            );
            return null;
        }
    }
}
