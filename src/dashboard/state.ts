import type { BootstrapClient } from '../core/index.js';
import {
    AUTOPLAY_FIELDS,
    defaultAutoplaySource,
    DEFAULTS,
    isKnownSetting,
    resolveAutoplaySeeds,
    SettingValidationError,
    validateSetting,
} from '../lib/SettingsSchema.js';
import { FILTERS } from './filters.js';
import type { PlayerSnapshot } from './shardApi.js';

// Kept as state-level exports for the dashboard API and its tests; the rules
// themselves live in lib/SettingsSchema.ts so every surface accepts one set.
export { SettingValidationError, validateSetting };

/** Fields of a player snapshot that are safe to ship with the page state. */
function playerView(player: PlayerSnapshot | null): Record<string, unknown> | null {
    if (!player) return null;
    return {
        title: player.title,
        author: player.author,
        duration: player.duration,
        position: player.position,
        queueLength: player.queueLength,
        upcoming: player.upcoming,
        volume: player.volume,
        paused: player.paused,
        loop: player.loop,
        autoplay: player.autoplay,
    };
}

function filterView(player: PlayerSnapshot | null): Array<Record<string, unknown>> {
    const active = new Set((player?.activeFilters ?? []).map(name => name.toLowerCase()));
    return FILTERS.map(filter => ({
        id: filter.id,
        label: filter.label,
        description: filter.description,
        value: filter.value,
        current: player?.filterValues[filter.id],
        active: active.has((filter.activeName ?? filter.id).toLowerCase()),
    }));
}

/**
 * Initial page state. Settings are replaced by the caller when the viewer may
 * manage the guild; read-only viewers get defaults so stored values never leak.
 */
export function initialState(
    guildId: string,
    player: PlayerSnapshot | null
): Record<string, unknown> {
    return {
        guildId,
        player: playerView(player),
        filters: filterView(player),
        settings: { ...DEFAULTS },
    };
}

/** Effective settings: schema defaults, stored overrides, then autoplay rows. */
export async function effectiveSettings(
    client: BootstrapClient,
    guildId: string
): Promise<Record<string, string>> {
    const stored = await client.db.getGuildSettings(guildId);
    const autoplay = await client.db.getAutoplaySetting(guildId).catch(() => null);
    const merged: Record<string, string> = { ...DEFAULTS, ...stored };

    if (autoplay) {
        merged.autoplaysource = autoplay.source;
        merged.autoplayseeds = autoplay.seeds;
    }

    // ownerid is managed by the permission claim flow, not the settings form.
    return Object.fromEntries(
        Object.entries(merged).filter(
            ([key]) =>
                Object.prototype.hasOwnProperty.call(DEFAULTS, key) || AUTOPLAY_FIELDS.has(key)
        )
    );
}

/**
 * Validate a whole dashboard form before writing anything, then persist it in
 * one transaction. Autoplay source and seeds are merged into a single
 * `AutoplaySetting` row, so a form that sends both cannot force `curated` over
 * the source the operator picked.
 */
export async function saveSettings(
    client: BootstrapClient,
    guildId: string,
    values: Record<string, string>
): Promise<void> {
    const entries: Record<string, string> = {};
    let source: string | undefined;
    let seeds: string | undefined;
    let reset = false;

    for (const [key, raw] of Object.entries(values)) {
        if (key === 'autoplayreset') {
            reset = raw !== '' && raw !== 'false' && raw !== '0';
            continue;
        }
        if (!isKnownSetting(key)) throw new SettingValidationError(`Unknown setting: ${key}`);
        const value = validateSetting(key, raw);
        if (key === 'autoplaysource') {
            if (value) source = value;
        } else if (key === 'autoplayseeds') {
            seeds = value;
        } else {
            entries[key] = value;
        }
    }

    let autoplay: { source: string; seeds: string } | 'delete' | null = null;
    if (source !== undefined || seeds !== undefined) {
        const current = await client.db.getAutoplaySetting(guildId).catch(() => null);
        const chosenSeeds = resolveAutoplaySeeds(
            seeds,
            current?.seeds,
            client.config.autoplaySeeds
        );
        autoplay = {
            source:
                source ??
                current?.source ??
                defaultAutoplaySource(chosenSeeds.length > 0, client.config.autoplayChart),
            seeds: chosenSeeds,
        };
    } else if (reset) {
        autoplay = 'delete';
    }

    await client.db.applySettings(guildId, entries, autoplay);
}

/** Single-key compatibility wrapper for the reset button and API clients. */
export async function saveSetting(
    client: BootstrapClient,
    guildId: string,
    key: string,
    value: string
): Promise<void> {
    await saveSettings(client, guildId, { [key]: value });
}
