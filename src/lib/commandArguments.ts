import type { OptionContext } from '../core/Context.js';

/**
 * Positional argument contract.
 *
 * The slash form reads options by name while the prefix form receives
 * whitespace-separated words, so the command layer used to keep a second
 * parser in every command: a named read for slash and a hand-written word
 * index for prefix. The copies drifted — `load` joined every word after the
 * playlist name while `playlist load` took only the first, and the two
 * orderings only agreed because a comment said so. A command now describes its
 * prefix layout once, keyed by action, and this module binds either transport
 * to the same values.
 *
 * Slots bind in declaration order: `at` counts from the word after the action,
 * `rest` takes every word after the slots bound so far, and `trailing` takes
 * the last word only when it names one of its values. On the slash path each
 * slot is read by `name`, so the two forms cannot disagree.
 */

/** How many prefix words an option takes, and from where. */
export type ArgumentPosition = number | 'rest' | { trailing: readonly string[] };

/** One option of a command, and how the prefix form supplies it. */
export interface ArgumentSlot<Field extends string> {
    /** Option name, exactly as declared in the command's `options` array. */
    name: Field;
    /** Prefix position: 0 is the first word after the action. */
    at: ArgumentPosition;
    /** Slash option type; prefix words bind as strings either way. */
    kind?: 'string' | 'integer';
    /** Lower-case the value from either transport. */
    lower?: boolean;
}

/** How the slash form names the action, and what prefix accepts. */
export interface ActionSpec {
    /** Slash option that carries the action word. */
    option?: string;
    /** The action is a subcommand name instead of an option value. */
    subcommand?: boolean;
    /** Value used when the action is absent. */
    fallback?: string;
    /** Lower-case the action; defaults to true. */
    lower?: boolean;
}

export interface ArgumentContract<Field extends string> {
    action?: ActionSpec;
    /**
     * Prefix layout per action; `default` covers every action without its own
     * entry. The slash form reads the same slots by name.
     */
    layouts: {
        default: readonly ArgumentSlot<Field>[];
    } & Record<string, readonly ArgumentSlot<Field>[] | undefined>;
}

/**
 * The resolved invocation: the action word plus one value per declared field.
 * A field the current action does not declare reads as an empty string.
 */
export interface Arguments<Field extends string> {
    /** Slash: the action option or subcommand; prefix: the first word. */
    action: string;
    /** The bound value for a field, '' when this action has no such slot. */
    get: (name: Field) => string;
}

function bind(value: string, slot: ArgumentSlot<string>): string {
    const trimmed = value.trim();
    return slot.lower ? trimmed.toLowerCase() : trimmed;
}

/** The action word from whichever transport supplied it. */
export function readAction(
    ctx: OptionContext,
    words: readonly string[],
    spec: ActionSpec = {}
): string {
    const interaction = ctx.interaction;
    let raw: string;
    if (interaction) {
        if (spec.subcommand) raw = interaction.options.getSubcommand(false) ?? '';
        else if (spec.option) raw = interaction.options.getString(spec.option) ?? '';
        else raw = '';
    } else {
        raw = words[0] ?? '';
    }
    const action = (raw || spec.fallback || '').trim();
    return spec.lower === false ? action : action.toLowerCase();
}

/** Bind a command's declared layout to its slash options or prefix words. */
export function readArguments<Field extends string>(
    ctx: OptionContext,
    words: readonly string[],
    contract: ArgumentContract<Field>
): Arguments<Field> {
    const action = readAction(ctx, words, contract.action);
    const bound: Record<string, string> = {};
    for (const layout of Object.values(contract.layouts)) {
        for (const slot of layout ?? []) bound[slot.name] = '';
    }
    const slots = contract.layouts[action] ?? contract.layouts.default;

    const interaction = ctx.interaction;
    if (interaction) {
        for (const slot of slots) {
            const raw =
                slot.kind === 'integer'
                    ? interaction.options.getInteger(slot.name)
                    : interaction.options.getString(slot.name);
            bound[slot.name] = bind(raw === null ? '' : String(raw), slot);
        }
        return { action, get: name => bound[name] ?? '' };
    }

    const remaining = [...(contract.action ? words.slice(1) : words)];
    for (const slot of slots) {
        if (typeof slot.at !== 'object') continue;
        const last = remaining[remaining.length - 1];
        if (last === undefined) continue;
        if (!slot.at.trailing.some(value => value.toLowerCase() === last.toLowerCase())) continue;
        bound[slot.name] = bind(last, slot);
        remaining.pop();
    }

    let cursor = 0;
    for (const slot of slots) {
        if (typeof slot.at === 'object') continue;
        if (slot.at === 'rest') {
            bound[slot.name] = bind(remaining.slice(cursor).join(' '), slot);
            cursor = remaining.length;
            continue;
        }
        bound[slot.name] = bind(remaining[slot.at] ?? '', slot);
        cursor = Math.max(cursor, slot.at + 1);
    }
    return { action, get: name => bound[name] ?? '' };
}
