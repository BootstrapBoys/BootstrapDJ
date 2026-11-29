import type { PrismaClient } from '../generated/prisma/client.js';
import { GuildStore } from './guilds.js';
import { PermissionStore } from './permissions.js';
import { PlaylistStore } from './playlists.js';
import { createPrismaClient, initializePrisma } from './prisma.js';
import { SessionStore } from './sessions.js';
import { SetupStore } from './setup.js';
import { StatsStore } from './stats.js';
import { UserStore } from './users.js';
import { VoiceStore } from './voice.js';

export type { StatsPruneResult } from './stats.js';

/**
 * Composition root for persistence.
 *
 * Each table group has its own store, constructed here against one Prisma
 * client; a caller reaches an operation through the store that owns it
 * (`db.playlists.list`, `db.setup.getSetup`). The class itself owns only the
 * process-level concerns: the connection PRAGMAs, a liveness probe, and the
 * per-guild write ordering that makes a saved session land before a delete.
 */
export default class ServerData {
    public readonly playlists: PlaylistStore;
    public readonly guilds: GuildStore;
    public readonly sessions: SessionStore;
    public readonly users: UserStore;
    public readonly voice: VoiceStore;
    public readonly permissions: PermissionStore;
    public readonly setup: SetupStore;
    public readonly stats: StatsStore;
    private readonly prisma: PrismaClient;
    /** PRAGMAs are connection/file scoped; every bot process runs this once. */
    private initPromise: Promise<void> | null = null;
    /**
     * Per-guild session writes. Persist, stop and destroy each fire a write
     * without awaiting it, so a snapshot taken before `/stop` could land after
     * the delete and resurrect the row. Chaining writes per guild makes the
     * last call win: an earlier save always settles before a later delete.
     */
    private readonly sessionWrites = new Map<string, Promise<void>>();

    public constructor(prisma?: PrismaClient) {
        this.prisma = prisma ?? createPrismaClient();
        this.playlists = new PlaylistStore(this.prisma);
        this.guilds = new GuildStore(this.prisma);
        this.sessions = new SessionStore(this.prisma);
        this.users = new UserStore(this.prisma);
        this.voice = new VoiceStore(this.prisma);
        this.permissions = new PermissionStore(this.prisma);
        this.setup = new SetupStore(this.prisma);
        this.stats = new StatsStore(this.prisma);
    }

    /** Cheap liveness probe used by the dashboard `/health` endpoint. */
    public async ping(): Promise<boolean> {
        try {
            await this.prisma.$queryRawUnsafe('SELECT 1');
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Enable SQLite's concurrent-reader mode. WAL lives in the database file, so
     * setting it once is enough; busy_timeout and synchronous are per-connection
     * and every bot process has to set them.
     */
    public async initialize(): Promise<void> {
        if (!this.initPromise) {
            this.initPromise = initializePrisma(this.prisma).catch(error => {
                this.initPromise = null;
                throw error;
            });
        }
        await this.initPromise;
    }

    /** Serialize one guild's session writes so call order is write order. */
    private enqueueSessionWrite(guildId: string, task: () => Promise<void>): Promise<void> {
        const previous = this.sessionWrites.get(guildId) ?? Promise.resolve();
        const next = previous.catch(() => undefined).then(task);
        this.sessionWrites.set(guildId, next);
        const release = (): void => {
            if (this.sessionWrites.get(guildId) === next) this.sessionWrites.delete(guildId);
        };
        void next.then(release, release);
        return next;
    }

    public async saveSession(session: {
        guildId: string;
        textId: string;
        voiceId: string;
        current: string | null;
        queue: string;
        loop: string;
        autoplay: boolean;
        volume: number;
        paused: boolean;
    }): Promise<void> {
        await this.enqueueSessionWrite(session.guildId, async () => {
            await this.sessions.save(session);
        });
    }

    public async deleteSession(guildId: string): Promise<void> {
        await this.enqueueSessionWrite(guildId, async () => {
            await this.sessions.remove(guildId);
        });
    }
}
