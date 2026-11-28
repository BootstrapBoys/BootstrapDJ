import type { BootstrapClient } from '../core/index.js';
import { languageName, SUPPORTED_LANGUAGES } from '../lib/i18n.js';
import {
    AUTOPLAY_FIELDS,
    AUTOPLAY_SOURCES,
    BOOLEAN_SETTINGS,
    defaultAutoplaySource,
    DEFAULTS,
    isKnownSetting,
    NUMERIC_SETTINGS,
    resolveAutoplaySeeds,
    SettingValidationError,
    validateSetting,
} from '../lib/SettingsSchema.js';
import { FILTERS } from './filters.js';
import type { PlayerSnapshot } from './shardApi.js';

// Kept as state-level exports for the dashboard API and its tests; the rules
// themselves live in lib/SettingsSchema.ts so every surface accepts one set.
export { SettingValidationError, validateSetting };

// ---- settings form definition -------------------------------------------

export type SettingsFieldKind = 'select' | 'boolean' | 'number' | 'text';

export interface SettingsFormOption {
    value: string;
    label: string;
}

export interface SettingsFormField {
    key: string;
    label: string;
    description: string;
    kind: SettingsFieldKind;
    options?: SettingsFormOption[];
}

export interface SettingsFormGroup {
    id: string;
    title: string;
    keys: string[];
}

export interface SettingsForm {
    groups: SettingsFormGroup[];
    fields: SettingsFormField[];
}

/**
 * Picker order: the shipped locales the dashboard has always listed first, in
 * that order, then any locale added under `locales/` later, so a new catalog
 * is selectable without editing the dashboard.
 */
const LANGUAGE_ORDER = [
    'en-US',
    'en-GB',
    'es-ES',
    'pt-BR',
    'fr',
    'de',
    'ru',
    'ja',
    'ko',
    'zh-CN',
    'zh-TW',
    'it',
    'tr',
    'pl',
    'nl',
    'id',
];

const SETTING_GROUPS: SettingsFormGroup[] = [
    { id: 'language', title: 'Language', keys: ['language'] },
    {
        id: 'playback',
        title: 'Playback',
        keys: [
            'defaultvolume',
            'defaultautoplay',
            'defaultrepeat',
            'defaultshuffle',
            'searchtype',
            'maxqueue',
            'maxuserqueue',
            'voteskip',
            'voteskippercent',
            'autocorrect',
            'volumeautomatic',
            'loudnesstarget',
        ],
    },
    {
        id: 'browserMode',
        title: 'Browser mode',
        keys: [
            'dashboardvoicechannel',
            'dashboardvoicepriority',
            'audiotapallowall',
            'audiotaproles',
        ],
    },
    { id: 'autoplay', title: 'Autoplay', keys: ['autoplaysource', 'autoplayseeds'] },
    {
        id: 'responses',
        title: 'Responses',
        keys: ['ephemeral', 'announce', 'announcechannel', 'deleteafter'],
    },
    {
        id: 'limits',
        title: 'Limits',
        keys: [
            'maxtracklength',
            'mintracklength',
            'maxusertracks',
            'maxusertrackslength',
            'maxplaylisttracks',
            'maxplaylistlength',
            'timeoutlisteners',
            'timeoutpause',
            'timeoutplaying',
            'timeoutconfirmation',
        ],
    },
    {
        id: 'access',
        title: 'Access and channels',
        keys: ['locked', 'allowthreads', 'commandchannel', 'voicechannel', 'disabledcommands'],
    },
];

/** English fallbacks; the browser prefers the translated dashboard catalog. */
const SETTING_LABELS: Record<string, string> = {
    language: 'Language',
    defaultvolume: 'Default volume',
    defaultautoplay: 'Default autoplay',
    defaultrepeat: 'Default repeat',
    defaultshuffle: 'Default shuffle',
    searchtype: 'Search engine',
    maxqueue: 'Max queue size',
    maxuserqueue: 'Max per-user queue',
    voteskip: 'Vote skip enabled',
    voteskippercent: 'Vote skip percent',
    autocorrect: 'Autocorrect suggestions',
    volumeautomatic: 'Automatic volume',
    loudnesstarget: 'Target loudness (LUFS)',
    autoplaysource: 'Source',
    autoplayseeds: 'Curated seeds',
    announce: 'Text announcements',
    announcechannel: 'Announcement channel ID',
    ephemeral: 'Ephemeral slash replies',
    deleteafter: 'Reply delete after (s)',
    maxtracklength: 'Max track length (s)',
    mintracklength: 'Min track length (s)',
    maxusertracks: 'Max user tracks',
    maxusertrackslength: 'Max user track length (s)',
    maxplaylisttracks: 'Max playlist tracks',
    maxplaylistlength: 'Max playlist length (s)',
    locked: 'Session locked',
    allowthreads: 'Commands in threads',
    dashboardvoicechannel: 'Dashboard voice channel ID',
    dashboardvoicepriority: 'Discord takes priority',
    audiotapallowall: 'Allow all members to listen',
    audiotaproles: 'Listening role IDs',
    timeoutlisteners: 'Listener timeout (s)',
    timeoutpause: 'Pause timeout (s)',
    timeoutplaying: 'Idle playback timeout (s)',
    timeoutconfirmation: 'Confirmation prompt (s)',
    commandchannel: 'Command channel ID',
    voicechannel: 'Required voice channel ID',
    disabledcommands: 'Disabled commands',
};

const SETTING_DESCRIPTIONS: Record<string, string> = {
    language: 'Language used by the bot for this server. English (United States) is the fallback.',
    defaultvolume: 'Volume applied to new tracks; adaptive loudness uses it as the reference gain.',
    defaultautoplay: 'Start autoplay as soon as the queue runs out.',
    defaultrepeat: 'Loop mode for a new session: off, current track, or whole queue.',
    defaultshuffle: 'Shuffle the queue when the session starts.',
    searchtype:
        'Lavalink search prefix used by slash commands, for example dzsearch, ytsearch, ytmsearch, or scsearch. Prefix commands use PREFIX_SEARCH_ENGINE.',
    maxqueue: 'Upper bound on tracks waiting in the queue.',
    maxuserqueue: 'Queue slots reserved for each member.',
    voteskip: 'Let members start a vote to skip the current track.',
    voteskippercent: 'Share of listeners that must agree before a vote-skip passes.',
    autocorrect: 'Run the closest command when a prefix command is mistyped.',
    volumeautomatic: 'Measure track loudness and steer volume toward the target LUFS.',
    loudnesstarget: 'Target integrated loudness in LUFS; -16 suits most music.',
    autoplaysource: 'Where autoplay starts: Deezer chart, curated seeds, or the legacy seed value.',
    autoplayseeds: 'Comma-separated search phrases used by the curated autoplay source.',
    announce: 'Post a text message when a track starts.',
    ephemeral:
        'Make slash replies private. Disable for normal public replies; prefix replies are always public.',
    announcechannel: 'Text channel ID for the extra announcement. Leave blank to skip it.',
    deleteafter: 'Seconds before replies are removed. 0 keeps them.',
    maxtracklength: 'Reject tracks longer than this many seconds. 0 turns the check off.',
    mintracklength: 'Reject tracks shorter than this many seconds. 0 turns the check off.',
    maxusertracks: 'Most tracks one member may queue. 0 turns the check off.',
    maxusertrackslength: 'Longest total duration one member may queue, in seconds. 0 turns it off.',
    maxplaylisttracks: 'Most tracks accepted from a single playlist. 0 turns the check off.',
    maxplaylistlength:
        'Longest total duration accepted from a playlist, in seconds. 0 turns it off.',
    timeoutlisteners: 'Disconnect after this many seconds without listeners. 0 disables.',
    timeoutpause: 'Disconnect after this many seconds paused. 0 disables.',
    timeoutplaying: 'Disconnect after this many seconds with nothing queued. 0 disables.',
    timeoutconfirmation: 'Ask “Still listening?” after this many seconds. 0 disables.',
    locked: 'Only server managers may change settings or run commands while locked.',
    allowthreads: 'Permit commands inside threads.',
    dashboardvoicechannel:
        'Voice channel ID the bot joins for browser-only playback. Blank uses the host DASHBOARD_VOICE_CHANNEL_ID fallback.',
    dashboardvoicepriority:
        'When Dashboard browser playback is active, a Discord user’s play command clears that queue and moves the bot to their voice channel. Disable to keep browser playback in place.',
    audiotapallowall:
        'Allow every member of this server to listen to dashboard audio. When disabled, only the listed roles, owner, and administrators may listen.',
    audiotaproles:
        'Comma-separated Discord role IDs allowed to listen when “Allow all members” is disabled. Invalid entries are ignored.',
    commandchannel: 'Only accept commands in this text channel ID. Blank accepts every channel.',
    voicechannel: 'Require callers to sit in this voice channel ID. Blank removes the requirement.',
    disabledcommands: 'Comma-separated command names disabled in this server.',
};

function languageOptions(): SettingsFormOption[] {
    const preferred = LANGUAGE_ORDER.filter(language => SUPPORTED_LANGUAGES.includes(language));
    const added = SUPPORTED_LANGUAGES.filter(language => !LANGUAGE_ORDER.includes(language));
    return [...preferred, ...added].map(value => ({ value, label: languageName(value) }));
}

/** Widget type comes from the schema row, so a new setting cannot miss it. */
function settingsField(key: string): SettingsFormField {
    const field: SettingsFormField = {
        key,
        label: SETTING_LABELS[key] ?? key,
        description: SETTING_DESCRIPTIONS[key] ?? '',
        kind: 'text',
    };
    if (key === 'language') return { ...field, kind: 'select', options: languageOptions() };
    if (key === 'autoplaysource') {
        return {
            ...field,
            kind: 'select',
            options: AUTOPLAY_SOURCES.map(value => ({ value, label: value })),
        };
    }
    if (BOOLEAN_SETTINGS.has(key)) return { ...field, kind: 'boolean' };
    if (NUMERIC_SETTINGS.has(key)) return { ...field, kind: 'number' };
    return field;
}

/** Fields the dashboard renders, in schema order, with the groups they belong to. */
export function settingsForm(): SettingsForm {
    return {
        groups: SETTING_GROUPS,
        fields: Object.keys(DEFAULTS).map(settingsField),
    };
}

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

/**
 * Single-key wrapper over `saveSettings`. No production path calls it — the
 * dashboard posts whole forms — but `tests/dashboard-settings.test.mjs` drives
 * the source/seed merge rules through it, so it stays.
 */
export async function saveSetting(
    client: BootstrapClient,
    guildId: string,
    key: string,
    value: string
): Promise<void> {
    await saveSettings(client, guildId, { [key]: value });
}
