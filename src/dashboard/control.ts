import { timingSafeEqual } from 'node:crypto';
import http from 'node:http';

import config from '../config.js';
import type { BootstrapClient } from '../core/index.js';
import {
    readAccess,
    remoteFilter,
    remoteGuildIds,
    remoteGuilds,
    remotePlayer,
    remotePlayerAction,
} from './cluster.js';
import { collectHealth } from './health.js';
import { collectMetrics } from './metrics.js';
import { addDashboardSong } from './playback.js';
import { audioTapTargetFor } from './audioTap.js';
import { applyDashboardListenerCount, scheduleDashboardCleanupFromSettings } from './cleanup.js';
import { clearDashboardListeners } from './listeners.js';
import { incrementCounter } from '../lib/PerformanceCounters.js';
import {
    addPlaylistTracks,
    clearPlaylist,
    createPlaylist,
    deletePlaylist,
    getPlaylistTracks,
    listPlaylists,
    loadPlaylist,
    removePlaylistTrack,
    removePlaylistTrackAt,
    renamePlaylist,
} from './playlists.js';
import { effectiveSettings, saveSettings, SettingValidationError } from './state.js';
import {
    dispatchPlaylistAction,
    dispatchPlaylistTrackAction,
    flagValue,
    isRecord,
    readBody,
    statsDays,
} from './http.js';

const CONTROL_HEADER = 'x-bootstrap-control';

function json(res: http.ServerResponse, status: number, payload: unknown): void {
    res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
    });
    res.end(JSON.stringify(payload));
}

function text(res: http.ServerResponse, status: number, payload: string): void {
    res.writeHead(status, { 'content-type': 'text/plain' });
    res.end(payload);
}

function authorized(req: http.IncomingMessage): boolean {
    const expected = config.dashboardControlSecret;
    const supplied = String(req.headers[CONTROL_HEADER] ?? '');
    if (!expected || supplied.length !== expected.length) return false;
    return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

function stringValue(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

async function handleControl(
    client: BootstrapClient,
    req: http.IncomingMessage,
    res: http.ServerResponse
): Promise<void> {
    if (!authorized(req)) {
        text(res, 401, 'unauthorized');
        return;
    }

    const method = req.method ?? '';
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;

    if (method === 'GET' && path === '/internal/guilds') {
        const userId = url.searchParams.get('userId');
        json(res, 200, await remoteGuilds(client, userId));
        return;
    }

    if (method === 'GET' && path === '/internal/guild-ids') {
        json(res, 200, await remoteGuildIds(client));
        return;
    }

    if (method === 'GET' && path === '/internal/access') {
        const guildId = url.searchParams.get('guildId') ?? '';
        const userId = url.searchParams.get('userId');
        json(res, 200, await readAccess(client, userId, guildId));
        return;
    }

    if (method === 'GET' && path === '/internal/player') {
        const guildId = url.searchParams.get('guildId') ?? '';
        incrementCounter('dashboardControlPlayerRequests');
        json(res, 200, await remotePlayer(client, guildId));
        return;
    }

    if (method === 'GET' && path === '/internal/audio-target') {
        const guildId = url.searchParams.get('guildId') ?? '';
        const target = audioTapTargetFor(client, guildId);
        json(res, 200, {
            target: target ? { url: target.url.toString(), password: target.password } : null,
        });
        return;
    }

    if (method === 'POST' && path === '/internal/dashboard-audio') {
        const body = await readBody(req);
        const guildId = stringValue(body.guildId);
        const count = Number(body.count);
        if (!guildId) {
            json(res, 400, { ok: false, status: 400, error: 'guildId is required' });
            return;
        }
        json(res, 200, {
            ok: true,
            count: applyDashboardListenerCount(client, guildId, count),
        });
        return;
    }

    if (method === 'POST' && path === '/internal/dashboard-audio/reset') {
        clearDashboardListeners();
        for (const guildId of client.queue.keys()) {
            void scheduleDashboardCleanupFromSettings(client, guildId);
        }
        json(res, 200, { ok: true });
        return;
    }

    if (method === 'POST' && path === '/internal/player') {
        const body = await readBody(req);
        const guildId = stringValue(body.guildId);
        const result = await remotePlayerAction(
            client,
            guildId,
            stringValue(body.action),
            Number(body.value ?? 0)
        );
        json(res, 200, result);
        return;
    }

    if (method === 'POST' && path === '/internal/play') {
        const body = await readBody(req);
        const guildId = stringValue(body.guildId);
        const userId = stringValue(body.userId);
        if (!guildId || !userId) {
            json(res, 400, { ok: false, status: 400, error: 'guildId and userId are required' });
            return;
        }
        json(res, 200, await addDashboardSong(client, guildId, userId, stringValue(body.query)));
        return;
    }

    if (method === 'POST' && path === '/internal/filter') {
        const body = await readBody(req);
        const value = body.value === undefined ? undefined : Number(body.value);
        const result = await remoteFilter(
            client,
            stringValue(body.guildId),
            stringValue(body.filter),
            Boolean(body.enabled),
            value
        );
        json(res, 200, result);
        return;
    }

    if (method === 'GET' && path === '/internal/settings') {
        const guildId = url.searchParams.get('guildId') ?? '';
        json(res, 200, await effectiveSettings(client, guildId));
        return;
    }

    if (method === 'POST' && path === '/internal/settings') {
        const body = await readBody(req);
        const guildId = stringValue(body.guildId);
        const raw = isRecord(body.values) ? body.values : {};
        const values: Record<string, string> = {};
        for (const [key, value] of Object.entries(raw)) values[key] = stringValue(value);
        try {
            // applySettings drops this process's cache row; other shards pick
            // the write up when their 5 s settings TTL expires.
            await saveSettings(client, guildId, values);
            json(res, 200, { ok: true });
        } catch (error) {
            if (error instanceof SettingValidationError) {
                json(res, 400, { error: error.message });
                return;
            }
            throw error;
        }
        return;
    }

    if (method === 'GET' && path === '/internal/stats') {
        const guildId = url.searchParams.get('guildId') ?? '';
        const days = statsDays(url.searchParams.get('days'));
        json(res, 200, await client.db.stats.getStats(guildId, days));
        return;
    }

    if (method === 'POST' && path === '/internal/stats/clear') {
        const body = await readBody(req);
        const guildId = stringValue(body.guildId);
        const removed = await client.db.stats.clearStats(guildId);
        json(res, 200, { ok: true, removed });
        return;
    }

    if (method === 'GET' && path === '/internal/me/stats') {
        const guildId = url.searchParams.get('guildId') ?? '';
        const userId = url.searchParams.get('userId') ?? '';
        json(res, 200, await client.db.stats.getUserStats(guildId, userId));
        return;
    }

    if (method === 'GET' && path === '/internal/health') {
        json(res, 200, await collectHealth(client));
        return;
    }

    if (method === 'GET' && path === '/internal/metrics') {
        json(res, 200, collectMetrics(client));
        return;
    }

    if (method === 'GET' && path === '/internal/user') {
        const userId = url.searchParams.get('id') ?? '';
        const cached = client.users.cache.get(userId);
        const user = cached ?? (await client.users.fetch(userId).catch(() => null));
        json(res, 200, user ? { name: user.username, avatar: user.displayAvatarURL() } : null);
        return;
    }

    if (method === 'GET' && path === '/internal/playlists') {
        const userId = url.searchParams.get('userId') ?? '';
        if (!userId) {
            json(res, 400, { error: 'userId is required' });
            return;
        }
        json(res, 200, await listPlaylists(client, userId));
        return;
    }

    if (method === 'POST' && path === '/internal/playlists') {
        const body = await readBody(req);
        const userId = stringValue(body.userId);
        const name = stringValue(body.name);
        if (!userId) {
            json(res, 400, { error: 'userId is required' });
            return;
        }
        const result = await dispatchPlaylistAction(stringValue(body.action), {
            create: () => createPlaylist(client, userId, name),
            rename: () => renamePlaylist(client, userId, name, stringValue(body.newName)),
            delete: () => deletePlaylist(client, userId, name),
        });
        if (!result) {
            json(res, 400, { ok: false, status: 400, error: 'Unknown playlist action' });
            return;
        }
        json(res, 200, result);
        return;
    }

    if (method === 'GET' && path === '/internal/playlists/tracks') {
        const userId = url.searchParams.get('userId') ?? '';
        const name = url.searchParams.get('name') ?? '';
        if (!userId) {
            json(res, 400, { error: 'userId is required' });
            return;
        }
        json(res, 200, await getPlaylistTracks(client, userId, name));
        return;
    }

    if (method === 'POST' && path === '/internal/playlists/tracks') {
        const body = await readBody(req);
        const userId = stringValue(body.userId);
        const name = stringValue(body.name);
        if (!userId) {
            json(res, 400, { ok: false, status: 400, error: 'userId is required' });
            return;
        }
        const action = stringValue(body.action);
        const result = await dispatchPlaylistTrackAction(action, {
            add: () =>
                addPlaylistTracks(
                    client,
                    userId,
                    name,
                    stringValue(body.query),
                    stringValue(body.guildId)
                ),
            remove: () => removePlaylistTrack(client, userId, name, stringValue(body.key)),
            removeAt: () => removePlaylistTrackAt(client, userId, name, Number(body.index ?? 0)),
            clear: () => clearPlaylist(client, userId, name),
        });
        if (!result) {
            json(res, 400, { ok: false, status: 400, error: 'Unknown playlist track action' });
            return;
        }
        json(res, 200, result);
        return;
    }

    if (method === 'POST' && path === '/internal/playlists/load') {
        const body = await readBody(req);
        const userId = stringValue(body.userId);
        const guildId = stringValue(body.guildId);
        const name = stringValue(body.name);
        const shuffle = flagValue(body.shuffle);
        if (!userId || !guildId) {
            json(res, 400, {
                ok: false,
                status: 400,
                error: 'userId and guildId are required',
            });
            return;
        }
        json(res, 200, await loadPlaylist(client, guildId, userId, name, shuffle));
        return;
    }

    text(res, 404, 'not found');
}

/**
 * Loopback control surface for the dashboard sidecar. It never binds a
 * non-loopback interface and requires the shared control secret.
 */
export function startDashboardControl(client: BootstrapClient): void {
    if (config.dashboardMode !== 'sidecar') return;
    if (!client.isCoordinator) return;
    if (!config.dashboardControlPort) {
        client.logger.error('[dashboard] DASHBOARD_CONTROL_PORT is required in sidecar mode');
        return;
    }
    if (!config.dashboardControlSecret) {
        client.logger.error('[dashboard] DASHBOARD_CONTROL_SECRET is required in sidecar mode');
        return;
    }

    const server = http.createServer((req, res) => {
        void handleControl(client, req, res).catch(error => {
            client.logger.warn(
                `[dashboard] control ${req.method ?? ''} ${req.url ?? '/'} failed: ${
                    error instanceof Error ? error.message : String(error)
                }`
            );
            if (!res.headersSent) {
                text(res, 500, 'internal error');
                return;
            }
            res.end();
        });
    });
    server.on('error', error => {
        client.logger.error(`[dashboard] control server error: ${error.message}`);
    });
    server.listen(config.dashboardControlPort, '127.0.0.1', () => {
        client.logger.info(
            `[dashboard] sidecar control http://127.0.0.1:${config.dashboardControlPort}`
        );
    });
}
