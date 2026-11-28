import { defineFilterCommand, numericFilterFor } from '../../lib/filterCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineFilterCommand({
    name: 'speed',
    description: {
        content: 'Sets the speed of the song',
        examples: ['speed 1.5'],
        usage: 'speed <number>',
    },
    aliases: ['speed'],
    args: true,
    run: numericFilterFor('speed', {
        invalid: ctx => tr(ctx, 'longtail:filters.invalidNumber'),
        outOfRange: ctx => tr(ctx, 'longtail:filters.speedRange'),
        success: (speed, ctx) => tr(ctx, 'longtail:filters.speedSet', { speed }),
    }),
});
