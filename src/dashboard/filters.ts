import { applyFilter, FILTER_SPECS } from '../lib/filterSpecs.js';
import type { EffectFilterSpec, FilterRange } from '../lib/filterSpecs.js';

export { applyFilter };
export type { FilterRange };

/**
 * Presentation metadata for one dashboard filter. Transport changes live in the
 * shared `FILTER_SPECS` table, so the catalogue can be serialised to the
 * browser without leaking Lavalink calls into the settings payload.
 */
export interface FilterDef {
    readonly id: string;
    readonly label: string;
    readonly description: string;
    readonly value?: FilterRange;
    /** Label the bot stores in `player.filters`, which users see in commands. */
    readonly activeName?: string;
    /** Filters sharing a group are mutually exclusive on the same track. */
    readonly group?: string;
}

function dashboardRow(spec: EffectFilterSpec): FilterDef {
    const row: FilterDef = {
        id: spec.id,
        label: spec.dashboard.label,
        description: spec.dashboard.description,
        activeName: spec.label,
        group: spec.group,
    };
    return spec.kind === 'value' ? { ...row, value: spec.value } : row;
}

/** Catalogue order is the order the dashboard renders the checkboxes in. */
export const FILTERS: readonly FilterDef[] = FILTER_SPECS.filter(
    (spec): spec is EffectFilterSpec => spec.kind !== 'reset'
).map(dashboardRow);
