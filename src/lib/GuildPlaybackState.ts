import type { Player } from 'shoukaku';

/**
 * Per-guild playback control state that belongs to the guild's player: a vote
 * in progress and a pending stop-at.
 *
 * Both the player lifecycle (track start, player destroy) and the commands that
 * create this state go through this module, so neither side depends on the
 * other's file, and any surface holding a guild id (dashboard, plugin) can read
 * or cancel the same state instead of re-deriving it. `/voteskip` and
 * `/endtime` re-export the functions for their existing API; the state itself
 * lives here, not in a command module.
 */

export type VoteSkipState = { key: string; voters: Set<string> };

const votes = new Map<string, VoteSkipState>();

/** A new track or a replaced player invalidates every vote cast on the old one. */
export function clearVoteSkip(guildId: string): void {
    votes.delete(guildId);
}

/** The guild's vote for the given track key; a changed key starts a fresh vote. */
export function voteSkipFor(guildId: string, key: string): VoteSkipState {
    let vote = votes.get(guildId);
    if (!vote || vote.key !== key) {
        vote = { key, voters: new Set() };
        votes.set(guildId, vote);
    }
    return vote;
}

interface PendingEndTime {
    timer: NodeJS.Timeout;
    player: Player;
    listener: () => void;
}

/** One pending stop-at per guild; a new /endtime replaces the old one. */
const pending = new Map<string, PendingEndTime>();

/** Drop the guild's pending stop-at timer and its player listener. */
export function cancelEndTime(guildId: string): void {
    const entry = pending.get(guildId);
    if (!entry) return;
    pending.delete(guildId);
    clearTimeout(entry.timer);
    entry.player.off('end', entry.listener);
}

/** Arm the single stop-at timer; a prior timer/listener is always removed. */
export function scheduleEndTime(
    guildId: string,
    player: Player,
    delayMs: number,
    onElapsed: () => void
): void {
    cancelEndTime(guildId);
    const listener = (): void => {
        clearTimeout(timer);
        pending.delete(guildId);
    };
    const timer = setTimeout(
        () => {
            pending.delete(guildId);
            player.off('end', listener);
            onElapsed();
        },
        Math.max(0, delayMs)
    );
    timer.unref();
    player.once('end', listener);
    pending.set(guildId, { timer, player, listener });
}

/** Reset every pending control for a guild; the player they belonged to is gone. */
export function resetGuildPlaybackState(guildId: string): void {
    clearVoteSkip(guildId);
    cancelEndTime(guildId);
}
