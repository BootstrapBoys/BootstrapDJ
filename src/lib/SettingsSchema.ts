import config from '../config.js';
import { LOOP_MODES } from './LoopMode.js';
import {
    DEFAULT_LANGUAGE,
    isSupportedLanguage,
    languageName,
    resolveLanguage,
    SUPPORTED_LANGUAGES,
} from './i18n.js';

export const AUTOPLAY_FIELDS = new Set(['autoplaysource', 'autoplayseeds', 'autoplayreset']);

/** Cold-start sources the autoplay commands and the dashboard accept. */
export const AUTOPLAY_SOURCES = ['chart', 'curated', 'legacy'] as const;
export type AutoplaySource = (typeof AUTOPLAY_SOURCES)[number];

/** Loop modes `Queue.applyDefaults` honours; every other value is ignored there. */
export const REPEAT_MODES = LOOP_MODES;

/** Settings stored as the exact strings `true`/`false`. */
export const BOOLEAN_SETTINGS: ReadonlySet<string> = new Set([
    'defaultautoplay',
    'defaultshuffle',
    'voteskip',
    'announce',
    'ephemeral',
    'autocorrect',
    'volumeautomatic',
    'locked',
    'allowthreads',
    'audiotapallowall',
    'dashboardvoicepriority',
]);

/** Integer settings and their accepted range (any integer from `min` up when `max` is unbounded). */
export const NUMERIC_SETTINGS: ReadonlyMap<string, { min: number; max: number }> = new Map([
    ['defaultvolume', { min: 0, max: 200 }],
    ['maxqueue', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['maxuserqueue', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['voteskippercent', { min: 0, max: 100 }],
    ['deleteafter', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['maxtracklength', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['mintracklength', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['maxusertracks', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['maxusertrackslength', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['maxplaylisttracks', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['maxplaylistlength', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['loudnesstarget', { min: -60, max: 0 }],
    ['timeoutlisteners', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['timeoutpause', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['timeoutplaying', { min: 0, max: Number.MAX_SAFE_INTEGER }],
    ['timeoutconfirmation', { min: 0, max: Number.MAX_SAFE_INTEGER }],
]);

export const MAX_SETTING_VALUE_LENGTH = 1_000;
export const MAX_AUTOPLAY_SEEDS = 10;

/**
 * Per-guild defaults as `/settings` and the dashboard report them. `searchtype`
 * and `maxqueue` mirror the process-wide fallbacks the enforcers use
 * (`config.searchEngine` in SearchEngine.ts, `config.maxQueueSize` in
 * PlayLimits.ts); hardcoding them here advertised 200 songs and `dzsearch`
 * while the bot capped at `MAX_QUEUE_SIZE` and searched YouTube.
 */
export const DEFAULTS: Record<string, string> = {
    defaultvolume: '100',
    defaultautoplay: 'false',
    defaultrepeat: 'off',
    defaultshuffle: 'false',
    searchtype: config.searchEngine,
    language: DEFAULT_LANGUAGE,
    maxqueue: String(config.maxQueueSize),
    maxuserqueue: '50',
    voteskip: 'true',
    voteskippercent: '50',
    announce: 'true',
    ephemeral: 'true',
    deleteafter: '10',
    commandchannel: '',
    voicechannel: '',
    announcechannel: '',
    disabledcommands: '',
    autoplaysource: '',
    autoplayseeds: '',
    maxtracklength: '0',
    mintracklength: '0',
    maxusertracks: '0',
    maxusertrackslength: '0',
    maxplaylisttracks: '0',
    maxplaylistlength: '0',
    autocorrect: 'false',
    volumeautomatic: 'false',
    loudnesstarget: '-16',
    locked: 'false',
    allowthreads: 'true',
    audiotapallowall: 'true',
    audiotaproles: '',
    dashboardvoicechannel: '',
    dashboardvoicepriority: 'true',
    timeoutlisteners: '5',
    timeoutpause: '0',
    timeoutplaying: '0',
    timeoutconfirmation: '0',
};

/**
 * A stored numeric setting, or `null` when it carries no usable value: a blank
 * row means "unset" (not zero), and anything that is not a finite, non-negative
 * number is malformed. `0` is a real value wherever a numeric setting accepts
 * it (`0` is unlimited for the caps and "never" for `deleteafter`), so callers
 * decide what an unset value falls back to — `DEFAULTS` for the reported and
 * enforced default, or the global config for a reply lifetime.
 */
export function settingNumber(value: string | null | undefined): number | null {
    if (value === undefined || value === null || value.trim() === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function isKnownSetting(key: string): key is keyof typeof DEFAULTS {
    return Object.prototype.hasOwnProperty.call(DEFAULTS, key) || AUTOPLAY_FIELDS.has(key);
}

/** A settings input that must be reported as rejected, not stored. */
export class SettingValidationError extends Error {
    public constructor(message: string) {
        super(message);
        this.name = 'SettingValidationError';
    }
}

export function isAutoplaySource(value: string): value is AutoplaySource {
    return (AUTOPLAY_SOURCES as readonly string[]).includes(value);
}

/** Enum-like settings are compared trimmed and lower-cased so `CHART` and ` chart ` agree. */
export function normalizeSettingEnum(value: string): string {
    return value.trim().toLowerCase();
}

/** Comma-separated seed list, trimmed, blank entries dropped, capped at the stored limit. */
export function splitSeeds(value: string): string[] {
    return value
        .split(',')
        .map(seed => seed.trim())
        .filter(Boolean)
        .slice(0, MAX_AUTOPLAY_SEEDS);
}

export function normalizeSeeds(value: string): string {
    return splitSeeds(value).join(', ');
}

/**
 * The seed list the next player will use: a value being set wins over the
 * stored row, which wins over the environment list.
 */
export function resolveAutoplaySeeds(
    added: string | undefined | null,
    stored: string | undefined | null,
    envSeeds: readonly string[]
): string {
    return added ?? stored ?? envSeeds.join(', ');
}

/**
 * Default cold-start source when the guild has no stored override: chart, then
 * curated when a seed exists, then the legacy value. `resolveColdStart` applies
 * the same order at playback time.
 */
export function defaultAutoplaySource(hasSeeds: boolean, autoplayChart: boolean): AutoplaySource {
    if (autoplayChart) return 'chart';
    return hasSeeds ? 'curated' : 'legacy';
}

/** Human-readable language list for `/language` and `/settings language`. */
export function availableLanguages(): string {
    return SUPPORTED_LANGUAGES.map(language => languageName(language)).join(', ');
}

/** Canonical locale for a supported language, or null when it is not shipped. */
export function resolveSettingLanguage(value: string): string | null {
    return isSupportedLanguage(value) ? resolveLanguage(value) : null;
}

/** Language-neutral summary of the accepted values, for error copy. */
export function describeSettingAcceptance(key: string): string {
    if (key === 'defaultrepeat') return REPEAT_MODES.join(' | ');
    if (BOOLEAN_SETTINGS.has(key)) return 'true | false';
    const numeric = NUMERIC_SETTINGS.get(key);
    if (!numeric) return '';
    const max = numeric.max === Number.MAX_SAFE_INTEGER ? '∞' : numeric.max;
    return `${numeric.min} – ${max}`;
}

/**
 * Validate and normalize one value for a guild setting. An empty string stays
 * an explicit "unset" for every key except autoplay source, which is ignored by
 * the caller; non-empty enums, booleans and integers must be exact.
 */
export function validateSetting(key: string, value: string): string {
    if (value.length > MAX_SETTING_VALUE_LENGTH) {
        throw new SettingValidationError(
            `${key} is longer than ${MAX_SETTING_VALUE_LENGTH} characters.`
        );
    }
    if (key === 'autoplayseeds') return normalizeSeeds(value);
    if (key === 'language') {
        if (value === '') return '';
        const language = resolveSettingLanguage(value);
        if (!language) {
            throw new SettingValidationError('Language is not available.');
        }
        return language;
    }
    if (value === '') return '';

    if (key === 'autoplaysource') {
        const source = normalizeSettingEnum(value);
        if (!isAutoplaySource(source)) {
            throw new SettingValidationError('Autoplay source must be chart, curated, or legacy.');
        }
        return source;
    }
    if (key === 'defaultrepeat') {
        const mode = normalizeSettingEnum(value);
        if (!(REPEAT_MODES as readonly string[]).includes(mode)) {
            throw new SettingValidationError('Repeat mode must be off, repeat, or queue.');
        }
        return mode;
    }
    if (BOOLEAN_SETTINGS.has(key)) {
        const flag = normalizeSettingEnum(value);
        if (flag !== 'true' && flag !== 'false') {
            throw new SettingValidationError(`${key} must be true or false.`);
        }
        return flag;
    }
    const numeric = NUMERIC_SETTINGS.get(key);
    if (numeric) {
        const parsed = Number(value);
        if (!Number.isInteger(parsed) || parsed < numeric.min || parsed > numeric.max) {
            throw new SettingValidationError(
                `${key} must be an integer between ${numeric.min} and ${numeric.max}.`
            );
        }
        return String(parsed);
    }
    return value;
}
