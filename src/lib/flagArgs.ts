/**
 * Prefix commands receive their arguments as whitespace-separated words, while
 * their documented forms use `key:value` (`sort by:title order:asc`,
 * `autoplayconfig source:chart`). Parsing that in each command is how the
 * examples drift from what the code reads, so every command that documents the
 * form shares this one parser.
 */
export interface FlagArgs {
    /** Recognised flags, lowercased key -> the text after the first colon. */
    values: Map<string, string>;
    /** The words that were not recognised flags, joined by single spaces. */
    rest: string;
}

export function parseFlagArgs(args: string[], keys: readonly string[]): FlagArgs {
    const pattern = new RegExp(`^(${keys.join('|')}):(.*)$`, 'i');
    const values = new Map<string, string>();
    const rest: string[] = [];
    for (const arg of args) {
        const match = pattern.exec(arg);
        if (match) {
            values.set(match[1].toLowerCase(), match[2]);
            continue;
        }
        rest.push(arg);
    }
    return { values, rest: rest.join(' ').trim() };
}
