import type { BootstrapClient } from '../../core/index.js';
import { Event } from '../../core/index.js';
import { sessionLeaseTtlMs } from '../../core/player/SessionRestorer.js';
import { isStandbyNode } from '../../lib/NodeConfig.js';
import { reportNodeReady } from '../../lib/NodeStatus.js';

/** A lease write that fails is retried; contention is not retried. */
const REJOIN_ATTEMPTS = 3;
const REJOIN_RETRY_MS = 5_000;

export default class NodeConnect extends Event {
    public constructor(client: BootstrapClient, file: string) {
        super(client, file, { name: 'nodeConnect' });
    }

    private configuredNames(): string[] {
        return this.client.config.lavalink.map(option => option.name);
    }

    private switchBack(node: string): void {
        const target = this.client.shoukaku.nodes.get(node);
        if (!target) return;
        this.client.queue.holdPositions();
        void this.client.queue
            .migrateToNode(target)
            .then(moved => {
                if (moved) {
                    this.client.logger.success(
                        `[nodes] moved ${moved} player(s) back to "${node}"`
                    );
                }
            })
            .catch(error =>
                this.client.logger.error(`[nodes] switch-back migration failed: ${error}`)
            );
    }

    /**
     * Rejoin on the lease or not at all. `false` from `claim` means a live
     * lease belongs to another bot, which is final; anything that throws is a
     * failed write, which is logged and retried because this path has no
     * heartbeat behind it.
     */
    private async rejoin247(guildId: string, attempt: number = 1): Promise<void> {
        try {
            await this.attemptRejoin247(guildId);
        } catch (error) {
            const retrying = attempt < REJOIN_ATTEMPTS;
            this.client.logger.warn(
                `[nodes] 24/7 rejoin of ${guildId} failed (attempt ${attempt}/${REJOIN_ATTEMPTS}, ${retrying ? `retrying in ${REJOIN_RETRY_MS / 1000}s` : 'giving up'}): ${error}`
            );
            if (retrying) {
                setTimeout(() => void this.rejoin247(guildId, attempt + 1), REJOIN_RETRY_MS);
            }
        }
    }

    private async attemptRejoin247(guildId: string): Promise<void> {
        const guild = this.client.guilds.cache.get(guildId);
        const bot = this.client.user;
        if (!guild || !bot) return;

        const stay = await this.client.db.setup.get_247(guildId);
        const row = Array.isArray(stay) ? stay[0] : stay;
        if (!row) return;
        const text = guild.channels.cache.get(row.textId);
        const voice = guild.channels.cache.get(row.voiceId);
        if (!text || !voice) return;

        const lease = await this.client.db.sessions.lease(guildId).catch(() => null);
        if (lease && lease.expiresAt.getTime() > Date.now() && lease.botId !== bot.id) return;
        if (!lease && !(await this.client.preferredBotStatus(guildId)).allowed) return;

        const claimed = await this.client.db.sessions.claim(
            guildId,
            bot.id,
            this.client.config.botName || bot.username,
            sessionLeaseTtlMs(this.client)
        );
        if (!claimed) return;

        if (
            !this.client.queue.has(guildId) &&
            (await this.client.db.sessions.get(guildId).catch(() => null))
        ) {
            await this.client.db.sessions.release(guildId, bot.id).catch(() => {});
            return;
        }

        try {
            await this.client.queue.create(guild, voice, text);
        } catch (error) {
            if (!this.client.queue.has(guildId)) {
                await this.client.db.sessions.release(guildId, bot.id).catch(() => {});
            }
            this.client.logger.warn(`[nodes] 24/7 rejoin failed for ${guild.id}: ${error}`);
        }
    }

    public async run(node: string): Promise<void> {
        if (isStandbyNode(node, this.configuredNames())) {
            this.client.logger.info(`[nodes] standby node "${node}" is ready`);
            return;
        }
        reportNodeReady(this.client, node, 'connect');
        this.switchBack(node);

        const rows = await this.client.db.setup.get_247();
        if (!rows) return;
        const entries = Array.isArray(rows) ? rows : [rows];
        for (const [index, entry] of entries.entries()) {
            setTimeout(() => void this.rejoin247(entry.guildId), index * 1000);
        }
    }
}
