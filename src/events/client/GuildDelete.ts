import { Guild } from 'discord.js';

import { BootstrapClient, Event } from '../../core/index.js';
import { postGuildNotice } from '../../lib/GuildNotice.js';
import { stopSetupJanitor } from '../../lib/SetupSystem.js';

export default class GuildDelete extends Event {
    public constructor(client: BootstrapClient, file: string) {
        super(client, file, { name: 'guildDelete' });
    }

    public async run(guild: Guild): Promise<unknown> {
        this.client.queue.get(guild.id)?.destroy();
        void this.client.db.deleteSession(guild.id).catch(() => {});
        // A re-invite must not inherit the previous install's panel or 24/7
        // row: the channel ids no longer exist and TrackStart would abort at
        // the missing setup channel while NodeConnect rejoins voice unasked.
        void this.client.db.setup.deleteSetup(guild.id).catch(() => {});
        void this.client.db.setup.delete_247(guild.id).catch(() => {});
        const botId = this.client.user?.id;
        if (botId) void this.client.db.sessions.release(guild.id, botId).catch(() => {});
        stopSetupJanitor(guild.id);
        return await postGuildNotice(this.client, guild, 'removed');
    }
}
