import http from 'node:http';

import type { PlaylistMutationResult } from './host.js';

/** Largest JSON body the public dashboard and the sidecar control server accept. */
const MAX_BODY_BYTES = 64_000;

/** A JSON object envelope: arrays, scalars and null are not accepted. */
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read one JSON object body. Oversize payloads and non-object envelopes are
 * rejected; an empty body reads as `{}`. Both the public dashboard and the
 * sidecar control server share this rule and surface the rejection themselves.
 */
export function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
        let raw = '';
        req.on('data', (chunk: Buffer) => {
            raw += chunk.toString('utf8');
            if (raw.length > MAX_BODY_BYTES) {
                reject(new Error('Request too large'));
                req.destroy();
            }
        });
        req.on('end', () => {
            if (!raw) {
                resolve({});
                return;
            }
            try {
                const parsed: unknown = JSON.parse(raw);
                if (!isRecord(parsed)) {
                    reject(new Error('Invalid JSON'));
                    return;
                }
                resolve(parsed);
            } catch {
                reject(new Error('Invalid JSON'));
            }
        });
        req.on('error', reject);
    });
}

/** Statistics window in whole days, clamped to 1..90 and defaulting to 7. */
export function statsDays(value: string | null): number {
    const requested = Number(value ?? 7);
    return Number.isFinite(requested) ? Math.min(90, Math.max(1, Math.floor(requested))) : 7;
}

/** Boolean API flags arrive as JSON booleans or as the string `'true'`. */
export function flagValue(value: unknown): boolean {
    return value === true || value === 'true';
}

/** Playlist mutations exposed by both the public and the control server. */
const PLAYLIST_ACTIONS = ['create', 'rename', 'delete'] as const;
export type PlaylistAction = (typeof PLAYLIST_ACTIONS)[number];

/** Track-list mutations exposed by both the public and the control server. */
const PLAYLIST_TRACK_ACTIONS = ['add', 'remove', 'removeAt', 'clear'] as const;
export type PlaylistTrackAction = (typeof PLAYLIST_TRACK_ACTIONS)[number];

type PlaylistActionHandlers = Record<PlaylistAction, () => Promise<PlaylistMutationResult>>;
type PlaylistTrackActionHandlers = Record<
    PlaylistTrackAction,
    () => Promise<PlaylistMutationResult>
>;

function isPlaylistAction(value: string): value is PlaylistAction {
    return (PLAYLIST_ACTIONS as readonly string[]).includes(value);
}

function isPlaylistTrackAction(value: string): value is PlaylistTrackAction {
    return (PLAYLIST_TRACK_ACTIONS as readonly string[]).includes(value);
}

/**
 * Run the handler for one playlist action; both servers build their handler
 * maps from the same action list, so a new action cannot reach only one mode.
 * Returns null for an unknown action so each server keeps its own error reply.
 */
export async function dispatchPlaylistAction(
    action: string,
    handlers: PlaylistActionHandlers
): Promise<PlaylistMutationResult | null> {
    if (!isPlaylistAction(action)) return null;
    return await handlers[action]();
}

/** Track-list counterpart of {@link dispatchPlaylistAction}. */
export async function dispatchPlaylistTrackAction(
    action: string,
    handlers: PlaylistTrackActionHandlers
): Promise<PlaylistMutationResult | null> {
    if (!isPlaylistTrackAction(action)) return null;
    return await handlers[action]();
}
