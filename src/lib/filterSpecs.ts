import type Dispatcher from '../core/Dispatcher.js';

/** Numeric knob a filter exposes in the dashboard (pitch, rate, speed). */
export interface FilterRange {
    readonly min: number;
    readonly max: number;
    readonly step: number;
    readonly fallback: number;
}

/** Dashboard copy for one filter row. */
export interface FilterPresentation {
    readonly label: string;
    readonly description: string;
}

interface FilterSpecBase {
    /** Dashboard id and `/filter` subcommand name. */
    readonly id: string;
    /** Command name when the command is spelled differently (distortion → distorsion). */
    readonly command?: string;
}

export interface ToggleFilterSpec extends FilterSpecBase {
    readonly kind: 'toggle';
    /** Value stored in `player.filters`; `/filters` and the dashboard both read it. */
    readonly label: string;
    /** Toggle-reply label, when it differs from the stored value. */
    readonly reply?: string;
    /** Filters sharing a group are mutually exclusive on the same track. */
    readonly group?: string;
    readonly dashboard: FilterPresentation;
    readonly on: (player: Dispatcher) => void | Promise<unknown>;
    readonly off: (player: Dispatcher) => void | Promise<unknown>;
}

export interface ValueFilterSpec extends FilterSpecBase {
    readonly kind: 'value';
    readonly label: string;
    readonly reply?: string;
    readonly group?: string;
    readonly value: FilterRange;
    readonly dashboard: FilterPresentation;
    readonly on: (player: Dispatcher, value: number) => void | Promise<unknown>;
    readonly off: (player: Dispatcher) => void | Promise<unknown>;
}

/** `reset` is routed by `/filter` but writes no single effect and has no dashboard row. */
export interface ResetFilterSpec extends FilterSpecBase {
    readonly kind: 'reset';
}

export type EffectFilterSpec = ToggleFilterSpec | ValueFilterSpec;
export type FilterSpec = EffectFilterSpec | ResetFilterSpec;

const BASS_GAIN = 0.34;
const BASS_BANDS = [0, 1, 2, 3].map(band => ({ band, gain: BASS_GAIN }));

/**
 * Every audio filter, declared once: the DSP transition, the label stored in
 * `player.filters`, the dashboard copy and the mutually-exclusive group drive
 * the filter commands, the `/filter` router and the dashboard catalogue.
 *
 * Order is the `/filter` subcommand order and, minus `reset`, the dashboard
 * checkbox order.
 */
export const FILTER_SPECS: readonly FilterSpec[] = [
    {
        kind: 'toggle',
        id: '8d',
        label: '8D',
        group: 'rotation',
        dashboard: { label: '8D', description: 'Rotating stereo image' },
        on: player => player.player.setRotation({ rotationHz: 0.2 }),
        off: player => player.player.setRotation(),
    },
    {
        kind: 'toggle',
        id: 'bassboost',
        label: 'bassboost',
        reply: 'Bassboost',
        dashboard: { label: 'Bass boost', description: 'Low-band equalizer lift' },
        on: player => player.player.setEqualizer(BASS_BANDS),
        off: player => player.player.setEqualizer([]),
    },
    {
        kind: 'toggle',
        id: 'distortion',
        command: 'distorsion',
        label: 'distorsion',
        reply: 'Distorsion',
        dashboard: { label: 'Distortion', description: 'Soft distortion effect' },
        on: player =>
            player.player.setDistortion({
                sinOffset: 0,
                sinScale: 1,
                cosOffset: 0,
                cosScale: 1,
                tanOffset: 0,
                tanScale: 1,
                offset: 0,
                scale: 1,
            }),
        off: player => player.player.setDistortion({}),
    },
    {
        kind: 'toggle',
        id: 'karaoke',
        label: 'karaoke',
        reply: 'Karaoke',
        dashboard: { label: 'Karaoke', description: 'Remove center vocals' },
        on: player =>
            player.player.setKaraoke({ level: 1, monoLevel: 1, filterBand: 220, filterWidth: 100 }),
        off: player => player.player.setKaraoke(),
    },
    {
        kind: 'toggle',
        id: 'nightcore',
        label: 'nightcore',
        reply: 'Nightcore',
        group: 'timescale',
        dashboard: { label: 'Nightcore', description: 'Faster, higher-pitched playback' },
        on: player => player.player.setTimescale({ speed: 1.165, pitch: 1.125, rate: 1.05 }),
        off: player => player.player.setTimescale(),
    },
    { kind: 'reset', id: 'reset' },
    {
        kind: 'toggle',
        id: 'rotation',
        label: 'rotation',
        group: 'rotation',
        dashboard: { label: 'Rotation', description: 'Rotating channel effect' },
        on: player => player.player.setRotation({ rotationHz: 0.2 }),
        off: player => player.player.setRotation(),
    },
    {
        kind: 'toggle',
        id: 'tremolo',
        label: 'tremolo',
        dashboard: { label: 'Tremolo', description: 'Amplitude modulation' },
        on: player => player.player.setTremolo({ depth: 0.75, frequency: 4 }),
        off: player => player.player.setTremolo(),
    },
    {
        kind: 'toggle',
        id: 'vibrato',
        label: 'vibrato',
        reply: 'Vibrato',
        dashboard: { label: 'Vibrato', description: 'Pitch modulation' },
        on: player => player.player.setVibrato({ depth: 0.75, frequency: 4 }),
        off: player => player.player.setVibrato(),
    },
    {
        kind: 'toggle',
        id: 'lowpass',
        label: 'lowpass',
        reply: 'Lowpass',
        dashboard: { label: 'Low pass', description: 'Smooth high frequencies' },
        on: player => player.player.setLowPass({ smoothing: 20 }),
        off: player => player.player.setLowPass({}),
    },
    {
        kind: 'value',
        id: 'pitch',
        label: 'pitch',
        group: 'timescale',
        value: { min: 1, max: 5, step: 0.05, fallback: 1 },
        dashboard: { label: 'Pitch', description: 'Set pitch multiplier' },
        on: (player, pitch) => player.player.setTimescale({ pitch, rate: 1, speed: 1 }),
        off: player => player.player.setTimescale(),
    },
    {
        kind: 'value',
        id: 'rate',
        label: 'rate',
        group: 'timescale',
        value: { min: 0.5, max: 5, step: 0.05, fallback: 1 },
        dashboard: { label: 'Rate', description: 'Set playback rate' },
        on: (player, rate) => player.player.setTimescale({ rate, pitch: rate, speed: 1 }),
        off: player => player.player.setTimescale(),
    },
    {
        kind: 'value',
        id: 'speed',
        label: 'speed',
        group: 'timescale',
        value: { min: 0.5, max: 5, step: 0.05, fallback: 1 },
        dashboard: { label: 'Speed', description: 'Set playback speed' },
        on: (player, speed) => player.player.setTimescale({ speed }),
        off: player => player.player.setTimescale(),
    },
];

/** Resolve a row by its canonical id (dashboard id and `/filter` subcommand name). */
export function filterById(id: string): FilterSpec | undefined {
    return FILTER_SPECS.find(spec => spec.id === id);
}

/** The effect row for a filter id, throwing when the id is unknown or `reset`. */
export function effectFilter(id: string): EffectFilterSpec {
    const spec = filterById(id);
    if (!spec || spec.kind === 'reset') throw new Error(`Unknown filter: ${id}`);
    return spec;
}

/** The numeric row for a filter id, throwing when it takes no value. */
export function valueFilter(id: string): ValueFilterSpec {
    const spec = effectFilter(id);
    if (spec.kind !== 'value') throw new Error(`Filter takes no value: ${id}`);
    return spec;
}

/**
 * Turning a grouped filter on implicitly turns its siblings off: they write one
 * Lavalink effect object, so the new write replaces the previous one.
 *
 * `name` may be the dashboard id or the label stored in `player.filters`.
 */
export function clearFilterSiblings(player: Dispatcher, name: string): void {
    const spec = FILTER_SPECS.find(
        (candidate): candidate is EffectFilterSpec =>
            candidate.kind !== 'reset' && (candidate.id === name || candidate.label === name)
    );
    if (!spec?.group) return;
    for (const sibling of FILTER_SPECS) {
        if (sibling.kind === 'reset' || sibling.id === spec.id || sibling.group !== spec.group) {
            continue;
        }
        player.filters = player.filters.filter(label => label !== sibling.label);
        delete player.filterValues[sibling.id];
    }
}

function withinRange(spec: EffectFilterSpec, value: number | undefined): number {
    const range = spec.kind === 'value' ? spec.value : undefined;
    const fallback = range?.fallback ?? 1;
    const requested = value ?? fallback;
    if (!range) return requested;
    const usable = Number.isFinite(requested) ? requested : fallback;
    return Math.min(range.max, Math.max(range.min, usable));
}

/** Apply or clear one dashboard filter, keeping the stored labels and values in step. */
export function applyFilter(
    player: Dispatcher,
    id: string,
    enabled: boolean,
    value?: number
): void {
    const spec = filterById(id);
    if (!spec || spec.kind === 'reset') throw new Error('Unknown filter');

    if (!enabled) {
        spec.off(player);
        delete player.filterValues[spec.id];
        player.filters = player.filters.filter(name => name !== spec.label);
        return;
    }

    clearFilterSiblings(player, spec.id);
    const applied = withinRange(spec, value);
    if (spec.kind === 'value') {
        spec.on(player, applied);
        player.filterValues[spec.id] = applied;
    } else {
        spec.on(player);
    }
    if (!player.filters.includes(spec.label)) {
        player.filters.push(spec.label);
    }
}
