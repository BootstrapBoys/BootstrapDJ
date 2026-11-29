/**
 * The loop modes a player can be in, in the order every control advances them.
 *
 * The button cycles and the `defaultrepeat` setting both derive from this
 * tuple, so adding or reordering a mode is one edit here; `tsc` then flags
 * every consumer whose union, copy or persisted value cannot represent it.
 */
export const LOOP_MODES = ['off', 'repeat', 'queue'] as const;

export type LoopMode = (typeof LOOP_MODES)[number];

/** The mode a LOOP control advances to from `current`. */
export function nextLoopMode(current: LoopMode): LoopMode {
    const index = LOOP_MODES.indexOf(current);
    return LOOP_MODES[(index + 1) % LOOP_MODES.length];
}
