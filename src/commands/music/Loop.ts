import { defineMusicCommand } from '../../lib/musicCommand.js';
import { nextLoopMode } from '../../lib/LoopMode.js';
import { tr } from '../../lib/i18nContext.js';
import { replyOk } from '../../lib/reply.js';

const LOOP_COPY: Record<string, string> = {
    repeat: 'commands:core.loopSong',
    queue: 'commands:core.loopQueue',
    off: 'commands:core.loopOff',
};

export default defineMusicCommand({
    name: 'loop',
    description: {
        content: 'loop the current song or the queue',
        examples: ['loop', 'loop queue', 'loop song'],
        usage: 'loop',
    },
    aliases: ['loop'],
    dj: false,
    run: async ({ client, ctx, player }) => {
        player.setLoop(nextLoopMode(player.loop));
        return await replyOk(client, ctx, tr(ctx, LOOP_COPY[player.loop]));
    },
});
