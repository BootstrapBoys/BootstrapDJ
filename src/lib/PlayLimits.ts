import type Dispatcher from '../core/Dispatcher.js';
import type { Song } from '../core/Dispatcher.js';
import type { BootstrapClient } from '../core/index.js';

import { formatDuration } from './NodeStatus.js';
import { DEFAULT_LANGUAGE, translate } from './i18n.js';
import { DEFAULTS, settingNumber } from './SettingsSchema.js';
import { parseSongBlacklist, SONGBLACKLIST_KEY } from './SongBlacklist.js';

export type PlayLimits = {
    maxTrackLength: number;
    minTrackLength: number;
    maxQueue: number;
    maxUserTracks: number;
    maxUserTracksLength: number;
    maxUserQueue: number;
    maxPlaylistTracks: number;
    maxPlaylistLength: number;
    /** Users barred from submitting songs; enforced on every enqueue path. */
    blacklisted: Set<string>;
};

/** Read per-guild playback limits once per command invocation. */
export async function getPlayLimits(client: BootstrapClient, guildId: string): Promise<PlayLimits> {
    const settings: Record<string, string> = await client.db
        .getGuildSettings(guildId)
        .catch(() => ({}));
    // Caps fall back to the same table `/settings` and the dashboard report, so
    // the advertised and enforced defaults cannot drift apart. The queue cap
    // reads the client config directly because `DEFAULTS.maxqueue` is derived
    // from it (tests/playrequest.test.mjs pins the fallback seam).
    const effective = (key: string): number =>
        settingNumber(settings[key]) ?? Number(DEFAULTS[key]);
    return {
        maxTrackLength: effective('maxtracklength'),
        minTrackLength: effective('mintracklength'),
        maxQueue: settingNumber(settings.maxqueue) ?? client.config.maxQueueSize,
        maxUserTracks: effective('maxusertracks'),
        maxUserTracksLength: effective('maxusertrackslength'),
        maxUserQueue: effective('maxuserqueue'),
        maxPlaylistTracks: effective('maxplaylisttracks'),
        maxPlaylistLength: effective('maxplaylistlength'),
        blacklisted: new Set(
            parseSongBlacklist(settings[SONGBLACKLIST_KEY]).map(entry => entry.id)
        ),
    };
}

/**
 * One guild-aware queue cap for every enqueue path. `maxQueue` is the
 * effective setting (guild override or `MAX_QUEUE_SIZE`); `0` means unlimited.
 */
export function queueHasRoom(player: Dispatcher, limits: PlayLimits, pending: number = 0): boolean {
    if (limits.maxQueue <= 0) return true;
    const queued = player.queue.length + (player.current ? 1 : 0) + pending;
    return queued < limits.maxQueue;
}

/** Returns a user-facing rejection reason, or null when the track fits. */
export function checkTrack(
    player: Dispatcher,
    track: Song,
    requesterId: string,
    limits: PlayLimits,
    pending: readonly Song[] = [],
    language: string = DEFAULT_LANGUAGE
): string | null {
    const copy = (key: string, variables: Record<string, string | number> = {}): string =>
        translate(`longtail:limits.${key}`, language, variables);
    if (limits.blacklisted.has(requesterId)) return copy('blacklisted');
    const lengthSeconds = track.info.isStream ? 0 : Math.round(track.info.length / 1000);
    if (limits.maxTrackLength > 0 && lengthSeconds > limits.maxTrackLength) {
        return copy('maxLength', {
            limit: formatDuration(limits.maxTrackLength * 1000),
        });
    }
    if (limits.minTrackLength > 0 && lengthSeconds > 0 && lengthSeconds < limits.minTrackLength) {
        return copy('minLength', {
            limit: formatDuration(limits.minTrackLength * 1000),
        });
    }
    // `/playnext <playlist>` builds its batch before inserting it, so the
    // queue alone would let every track pass the queue/user caps; the pending
    // batch counts against the same room predicate every enqueue path uses.
    if (!queueHasRoom(player, limits, pending.length)) {
        return copy('queueFull', { count: limits.maxQueue });
    }
    const requested = [...player.queue, ...pending].filter(
        item => item.info.requester?.id === requesterId
    );
    if (limits.maxUserQueue > 0 && requested.length >= limits.maxUserQueue) {
        return copy('userQueue', { count: limits.maxUserQueue });
    }
    if (limits.maxUserTracks > 0 && requested.length >= limits.maxUserTracks) {
        return copy('userTracks', { count: limits.maxUserTracks });
    }
    if (limits.maxUserTracksLength > 0) {
        const total = requested.reduce(
            (sum, item) => sum + (item.info.isStream ? 0 : item.info.length),
            0
        );
        if (
            total + (track.info.isStream ? 0 : track.info.length) >
            limits.maxUserTracksLength * 1000
        ) {
            return copy('userLength', {
                length: formatDuration(limits.maxUserTracksLength * 1000),
            });
        }
    }
    return null;
}
