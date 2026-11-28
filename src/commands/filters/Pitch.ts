import { defineFilterCommand, numericFilterFor } from '../../lib/filterCommand.js';
import { tr } from '../../lib/i18nContext.js';

export default defineFilterCommand({
    name: 'pitch',
    description: {
        content: 'on/off the pitch filter',
        examples: ['pitch 1'],
        usage: 'pitch <number>',
    },
    aliases: ['ph'],
    args: true,
    run: numericFilterFor('pitch', {
        invalid: ctx => tr(ctx, 'longtail:filters.invalidNumber'),
        outOfRange: ctx => tr(ctx, 'longtail:filters.pitchRange'),
        success: (pitch, ctx) => tr(ctx, 'longtail:filters.pitchSet', { pitch }),
    }),
});
