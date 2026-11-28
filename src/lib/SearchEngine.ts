import type { BootstrapClient, Context } from '../core/index.js';

/**
 * Resolve the engine for a guild-scoped search outside an interaction, such as
 * a dashboard add: the guild's `searchtype` wins, then the process default.
 * A missing guild id (a user-scoped action with no guild selected yet) has no
 * setting to read and uses the default engine.
 */
export async function resolveGuildSearchEngine(
    client: BootstrapClient,
    guildId: string,
    settings?: Record<string, string>
): Promise<string> {
    if (!guildId) return client.config.searchEngine;
    const loaded: Record<string, string> =
        settings ?? (await client.db.getGuildSettings(guildId).catch(() => ({})));
    return loaded.searchtype || client.config.searchEngine;
}

/**
 * Resolve the engine for a user-facing search. Prefix commands deliberately
 * use the lighter YouTube search even when slash commands are configured for
 * Deezer; URLs ignore the engine inside Queue.search().
 */
export async function resolveSearchEngine(
    client: BootstrapClient,
    ctx: Context,
    settings?: Record<string, string>
): Promise<string> {
    if (!ctx.isInteraction) return client.config.prefixSearchEngine;
    return await resolveGuildSearchEngine(client, ctx.guild?.id ?? '', settings);
}
